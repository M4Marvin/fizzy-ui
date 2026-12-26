import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/lib/api";
import { dueChip, initials, parseSteps, stripSteps } from "../src/lib/format";
import { isDoneBucketTitle, partitionTasks, placementStateFor } from "../src/lib/queries";
import {
  clearUserState,
  getBucketColors,
  getPins,
  setBucketColor,
  setPins,
} from "../src/lib/store";

function jsonResponse(body: unknown, status = 200): Response {
  const text = JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
    text: async () => text,
  } as Response;
}

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: string) => handler(String(input)));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("format invariants", () => {
  it("compares due dates by local calendar day rather than 24-hour spans", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 23, 30, 0));
    expect(dueChip(new Date(2026, 5, 16, 0, 30, 0).toISOString())?.text).toBe("tomorrow");

    vi.setSystemTime(new Date(2026, 5, 15, 0, 30, 0));
    expect(dueChip(new Date(2026, 5, 15, 23, 30, 0).toISOString())?.text).toBe("today");
  });

  it("returns a placeholder initial for blank names", () => {
    expect(initials(" ")).toBe("?");
  });

  it("masks fenced checklists with info strings and indented fences", () => {
    const md = [
      "```ts",
      "```js",
      "- [ ] still fenced",
      "```",
      "  ~~~md",
      "  - [ ] indented fenced",
      "  ~~~",
      "- [ ] real step",
    ].join("\n");

    expect(parseSteps(md).map((step) => step.text)).toEqual(["real step"]);
    expect(stripSteps(md)).toContain("- [ ] still fenced");
    expect(stripSteps(md)).toContain("- [ ] indented fenced");
  });
});

describe("done bucket classification", () => {
  it("classifies done-like titles and rejects unrelated ones", () => {
    for (const title of ["Done", "Completed", "Archived", "Read", "Closed", "  done  "]) {
      expect(isDoneBucketTitle(title)).toBe(true);
    }
    for (const title of ["Maybe?", "Not Now", "In Progress", "Done today", ""]) {
      expect(isDoneBucketTitle(title)).toBe(false);
    }
  });
});

describe("task stage partition invariant", () => {
  it("places every task in exactly one stage (no duplicates)", () => {
    const allTasks = [
      { id: 1, done: false },
      { id: 2, done: true },
      { id: 3, done: false },
      { id: 4, done: true },
    ];
    const placed = [
      { id: 10, tasks: [{ id: 1, done: false }, { id: 2, done: true }] },
      // id 1 and id 2 also appear here (stale duplicate) and must not duplicate.
      { id: 20, tasks: [{ id: 1, done: false }, { id: 2, done: true }] },
      { id: 30, tasks: [{ id: 3, done: false }] }, // done bucket (id 30)
    ];
    const part = partitionTasks(allTasks, placed, new Set([30]));

    const where = new Map<number, string[]>();
    for (const t of part.done) where.set(t.id, [...(where.get(t.id) ?? []), "done"]);
    for (const [bid, list] of part.openByBucket) {
      for (const t of list) where.set(t.id, [...(where.get(t.id) ?? []), "bucket:" + bid]);
    }
    for (const t of part.orphanOpen) where.set(t.id, [...(where.get(t.id) ?? []), "maybe"]);

    for (const id of [1, 2, 3, 4]) {
      expect(where.get(id), "task " + id + " stages").toHaveLength(1);
    }
    expect(where.get(1)).toEqual(["bucket:10"]);
    expect(where.get(2)).toEqual(["done"]);
    // Open task placed in a Done bucket appears only in Done, never an open column.
    expect(where.get(3)).toEqual(["done"]);
    // Done task not in any bucket appears only in Done.
    expect(where.get(4)).toEqual(["done"]);
  });

  it("moving a Done card into an open column clears done", () => {
    const patch = placementStateFor({ done: true, project_id: 1 }, "In Progress", 1);
    expect(patch).toEqual({ done: false });
    const moved = partitionTasks(
      [{ id: 2, done: patch.done }],
      [{ id: 10, tasks: [{ id: 2, done: patch.done }] }],
      new Set([30])
    );
    expect(moved.done).toHaveLength(0);
    expect(moved.openByBucket.get(10)?.map((t) => t.id)).toEqual([2]);
  });

  it("moving across boards sets project_id and clears done for an open lane", () => {
    expect(placementStateFor({ done: true, project_id: 1 }, "Todo", 2)).toEqual({
      done: false,
      project_id: 2,
    });
    expect(placementStateFor({ done: false, project_id: 1 }, "Done", 2)).toEqual({
      done: true,
      project_id: 2,
    });
  });
});

describe("safe user storage", () => {
  it("treats malformed pin data as empty instead of crashing", () => {
    localStorage.setItem("fizzy-ui-pins", "{}");
    expect(getPins()).toEqual([]);
  });

  it("clears pins and bucket colors for a new user", () => {
    setPins([{ id: 1, title: "Task", project: "Board", pid: 2 }]);
    setBucketColor(3, "#ff0000");
    expect(getPins()).toHaveLength(1);
    expect(getBucketColors()).toEqual({ 3: "#ff0000" });

    clearUserState();

    expect(getPins()).toEqual([]);
    expect(getBucketColors()).toEqual({});
    expect(localStorage.getItem("fizzy-ui-pins")).toBeNull();
    expect(localStorage.getItem("fizzy-ui-bucket-colors")).toBeNull();
  });
});

describe("api refresh and logout races", () => {
  let unauthorized: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    unauthorized = vi.fn();
    window.addEventListener("fizzy:unauthorized", unauthorized);
  });

  afterEach(() => {
    window.removeEventListener("fizzy:unauthorized", unauthorized);
  });

  it("keeps the stored token on a transient 503 refresh and does not emit unauthorized", async () => {
    mockFetch((url) => {
      if (url === "/api/v2/login") return jsonResponse({ token: "tok-transient" });
      if (url === "/api/v2/user") return jsonResponse({}, 401);
      if (url === "/api/v2/user/token/refresh") return jsonResponse({}, 503);
      throw new Error("unexpected fetch " + url);
    });

    await api.login("alice", "secret");
    expect(api.token).toBe("tok-transient");

    await expect(api.me()).rejects.toMatchObject({ code: 503 });

    expect(api.token).toBe("tok-transient");
    expect(localStorage.getItem("fizzy-ui-token")).toBe("tok-transient");
    expect(unauthorized).not.toHaveBeenCalled();
  });

  it("clears the stored token and emits unauthorized when refresh returns 401", async () => {
    mockFetch((url) => {
      if (url === "/api/v2/login") return jsonResponse({ token: "tok-auth" });
      if (url === "/api/v2/user") return jsonResponse({}, 401);
      if (url === "/api/v2/user/token/refresh") return jsonResponse({}, 401);
      throw new Error("unexpected fetch " + url);
    });

    await api.login("alice", "secret");
    expect(api.token).toBe("tok-auth");

    await expect(api.me()).rejects.toMatchObject({ code: 401 });

    expect(api.token).toBe("");
    expect(localStorage.getItem("fizzy-ui-token")).toBeNull();
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });

  it("prevents an in-flight logout from clearing a newer login's token", async () => {
    let loginCount = 0;
    let resolveLogout: (response: Response) => void = () => {};
    const logoutResponse = new Promise<Response>((resolve) => {
      resolveLogout = resolve;
    });

    mockFetch((url) => {
      if (url === "/api/v2/login") {
        loginCount += 1;
        return jsonResponse({ token: loginCount === 1 ? "old-token" : "new-token" });
      }
      if (url === "/api/v2/logout") return logoutResponse;
      throw new Error("unexpected fetch " + url);
    });

    await api.login("alice", "secret");
    expect(api.token).toBe("old-token");

    const loggingOut = api.logout();
    await api.login("alice", "secret");
    expect(api.token).toBe("new-token");

    resolveLogout(jsonResponse({}));
    await loggingOut;

    expect(api.token).toBe("new-token");
    expect(localStorage.getItem("fizzy-ui-token")).toBe("new-token");
  });
});
