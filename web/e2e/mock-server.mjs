import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DIST = resolve(__dirname, "../dist");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const USERS = [
  { id: 1, username: "marvin", name: "Marvin" },
  { id: 2, username: "ada", name: "Ada Lovelace" },
  { id: 3, username: "lin", name: "Lin" },
];
const MARVIN = USERS[0];

function createSeed() {
  const now = Date.now();
  const iso = (daysAgo, hoursAgo = 0) =>
    new Date(now - daysAgo * 86400000 - hoursAgo * 3600000).toISOString();

  const labels = [
    { id: 1, title: "bug", hex_color: "e64553" },
    { id: 2, title: "design", hex_color: "cba6f7" },
    { id: 3, title: "backend", hex_color: "89b4fa" },
    { id: 4, title: "ops", hex_color: "a6e3a1" },
  ];

  const state = {
    labels,
    projects: [
      { id: 1, title: "Product", description: "Fizzy UI on Vikunja" },
      { id: 2, title: "Personal", description: "Life admin" },
      { id: 3, title: "Home Lab", description: "Servers and infra" },
    ],
    views: [
      { id: 1001, title: "Kanban", project_id: 1, view_kind: "kanban", default_bucket_id: 103, done_bucket_id: 105 },
      { id: 1002, title: "Kanban", project_id: 2, view_kind: "kanban", default_bucket_id: 203, done_bucket_id: 0 },
      { id: 1003, title: "Kanban", project_id: 3, view_kind: "kanban", default_bucket_id: 303, done_bucket_id: 0 },
    ],
    buckets: [
      { id: 101, title: "Maybe?", project_view_id: 1001, position: 0, count: 0, tasks: [] },
      { id: 102, title: "Not Now", project_view_id: 1001, position: 1, count: 0, tasks: [] },
      { id: 103, title: "In Progress", project_view_id: 1001, position: 2, count: 0, tasks: [] },
      { id: 104, title: "Next Up", project_view_id: 1001, position: 3, count: 0, tasks: [] },
      { id: 105, title: "Done", project_view_id: 1001, position: 4, count: 0, tasks: [] },
      { id: 201, title: "Not Now", project_view_id: 1002, position: 0, count: 0, tasks: [] },
      { id: 202, title: "Maybe?", project_view_id: 1002, position: 1, count: 0, tasks: [] },
      { id: 203, title: "Todo", project_view_id: 1002, position: 2, count: 0, tasks: [] },
      { id: 204, title: "Doing", project_view_id: 1002, position: 3, count: 0, tasks: [] },
      { id: 301, title: "Not Now", project_view_id: 1003, position: 0, count: 0, tasks: [] },
      { id: 302, title: "Maybe?", project_view_id: 1003, position: 1, count: 0, tasks: [] },
      { id: 303, title: "Projects", project_view_id: 1003, position: 2, count: 0, tasks: [] },
    ],
    tasks: [],
    comments: {},
    notifications: [
      { id: 1, title: "Ada assigned you a card", message: "Fix drag-and-drop on touch devices", read: false, created: iso(0, 1), task_id: 1 },
      { id: 2, title: "Lin commented", message: "Board empty state needs illustration", read: false, created: iso(0, 2), task_id: 2 },
      { id: 3, title: "Mentioned in Home Lab", message: "Move Postgres to new volume", read: true, created: iso(1, 0), task_id: 30 },
    ],
    subscriptions: new Set(),
    nextId: 500,
  };

  function mkTask(o) {
    return {
      id: o.id,
      title: o.title,
      description: o.description ?? "",
      project_id: o.project_id,
      done: !!o.done,
      due_date: o.due_date ?? "",
      priority: o.priority ?? 0,
      is_favorite: !!o.fav,
      labels: (o.labels ?? []).map((i) => labels.find((l) => l.id === i)),
      assignees: (o.assignees ?? []).map((i) => USERS.find((u) => u.id === i)),
      attachments: o.attachments ?? null,
      created_by: o.creator ?? MARVIN,
      updated: o.updated ?? iso(0, 2),
      created: o.created ?? iso(0, 5),
    };
  }

  state.tasks = [
    mkTask({ id: 1, project_id: 1, title: "Fix drag-and-drop on touch devices", description: "Dragging a card on iOS Safari sometimes scrolls the column instead.\n\n- [x] Reproduce on iOS 18\n- [ ] Add touch-action: none to draggable\n- [ ] Verify with TalkBack\n\nSee https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events", labels: [1, 3], assignees: [1, 2], fav: true, due_date: iso(0, 0), updated: iso(0, 1), created: iso(0, 4), creator: MARVIN, attachments: [{ id: 1, name: "screenshot.png" }] }),
    mkTask({ id: 2, project_id: 1, title: "Board empty state needs illustration", description: "Current empty boards just show blank columns. Add a rotated blank slate like Fizzy.\n\n| State | Needs |\n|---|---|\n| Empty | Copy + CTA |\n| Filtered | Clear filters |", labels: [2], assignees: [3], updated: iso(0, 2), created: iso(0, 3), creator: USERS[1] }),
    mkTask({ id: 3, project_id: 1, title: "Notifications tray: mark all read fails silently", description: "When POST /notifications returns 500 the tray shows no error and unread badge stays.", labels: [1], assignees: [1], updated: iso(1, 2), created: iso(1, 4), creator: MARVIN }),
    mkTask({ id: 4, project_id: 1, title: "Add Cmd+K search palette", description: "Search is currently a footer input. Move to a command palette with keyboard navigation.", labels: [2], assignees: [1], updated: iso(2, 3), created: iso(2, 5), creator: USERS[2] }),
    mkTask({ id: 5, project_id: 1, title: "Audit Catppuccin color contrast", description: "Several overlay0 labels fail WCAG AA on mantle background.\n\n- [ ] Check metadata\n- [ ] Check done column opacity", labels: [2], assignees: [2], updated: iso(3, 1), created: iso(4, 2), creator: USERS[1] }),
    mkTask({ id: 6, project_id: 1, title: "Persist column collapse per board", description: "Collapse state should remember which column is open per board.", labels: [3], assignees: [1], updated: iso(4, 0), created: iso(5, 0), creator: MARVIN }),
    mkTask({ id: 7, project_id: 1, title: "Legacy vanilla client still in public/", description: "Remove the old client or move it to reference/ to avoid deploying wrong build.", labels: [4], assignees: [1], updated: iso(5, 0), created: iso(6, 0), creator: MARVIN }),
    mkTask({ id: 8, project_id: 1, title: "Large bundle: 830 KB single chunk", description: "CardDialog, markdown and zod are all in the initial bundle. Lazy load the dialog.", labels: [4], assignees: [1], updated: iso(0, 3), created: iso(1, 1), creator: USERS[2] }),
    mkTask({ id: 9, project_id: 1, title: "Kanban filter does not hide done cards", description: "Filtering for tag or text still shows every done card in the Done column.", labels: [1], assignees: [2], done: true, updated: iso(0, 4), created: iso(2, 2), creator: MARVIN }),
    mkTask({ id: 10, project_id: 1, title: "Deploy smoke test notes", description: "Document the rsync deploy and how to roll back.", labels: [4], assignees: [1], done: true, updated: iso(0, 6), created: iso(3, 1), creator: MARVIN }),
    mkTask({ id: 11, project_id: 1, title: "Write migration guide from legacy UI", description: "Short doc for teammates switching from the old client.", labels: [4], assignees: [3], updated: iso(6, 0), created: iso(6, 1), creator: USERS[1] }),
    mkTask({ id: 12, project_id: 1, title: "Keyboard shortcut help dialog", description: "Pressing ? should open a shortcut cheat sheet.", labels: [2], assignees: [1], updated: iso(9, 5), created: iso(10, 0), creator: MARVIN }),
    mkTask({ id: 20, project_id: 2, title: "Renew passport", description: "Appointment on the 28th. Bring old passport and photo.", labels: [], assignees: [1], due_date: iso(-2, 0), updated: iso(0, 1), created: iso(0, 3), creator: MARVIN }),
    mkTask({ id: 21, project_id: 2, title: "Plan weekend hike", description: "- [x] Pick trail\n- [ ] Check weather\n- [ ] Pack water filter", labels: [], assignees: [1], fav: true, updated: iso(0, 2), created: iso(0, 4), creator: MARVIN }),
    mkTask({ id: 22, project_id: 2, title: "Book dentist", description: "Overdue by a month.", labels: [], assignees: [1], due_date: iso(-5, 0), updated: iso(12, 0), created: iso(14, 0), creator: MARVIN }),
    mkTask({ id: 23, project_id: 2, title: "File taxes", description: "Gather receipts from the shared folder.", labels: [], assignees: [1], done: true, updated: iso(0, 5), created: iso(2, 0), creator: MARVIN }),
    mkTask({ id: 30, project_id: 3, title: "Move Postgres to new volume", description: "Backup first. Then update the compose mount.", labels: [4], assignees: [1], due_date: iso(-1, 0), updated: iso(0, 2), created: iso(0, 5), creator: MARVIN }),
    mkTask({ id: 31, project_id: 3, title: "Set up offsite restic backup", description: "restic to the Hetzner storage box.\n\n```\nrestic -r sftp:backup:repo init\n```", labels: [4], assignees: [1], updated: iso(1, 0), created: iso(1, 2), creator: MARVIN }),
    mkTask({ id: 32, project_id: 3, title: "Upgrade Caddy to 2.10", description: "Check module list before upgrading.", labels: [4], assignees: [1], fav: true, updated: iso(0, 7), created: iso(0, 8), creator: MARVIN }),
    mkTask({ id: 33, project_id: 3, title: "Replace node_exporter with alloy", description: "", labels: [4], assignees: [1], done: true, updated: iso(0, 4), created: iso(1, 1), creator: MARVIN }),
  ];

  function place(tid, bid) {
    for (const b of state.buckets) b.tasks = (b.tasks || []).filter((t) => t.id !== tid);
    const b = state.buckets.find((x) => x.id === bid);
    const t = state.tasks.find((x) => x.id === tid);
    if (b && t) {
      t.bucket_id = b.id;
      b.tasks = [...(b.tasks || []), t];
    }
  }

  place(1, 103); place(2, 103); place(3, 103); place(4, 104); place(5, 104);
  place(6, 102); place(7, 102); place(8, 103);
  place(9, 105); place(10, 105);
  // 11 and 12 are deliberately unplaced (orphan open tasks rendered in Maybe?).
  place(20, 203); place(21, 204); place(22, 202); place(23, 204);
  place(30, 303); place(31, 303); place(32, 302); place(33, 303);

  state.comments = {
    1: [
      { id: 1, comment: "Reproduced on iPhone 15, iOS 18.3. The column scroll wins every time.", created: iso(0, 3), author: USERS[1] },
      { id: 2, comment: "Likely because the drag handle does not set touch-action. See [Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events).", created: iso(0, 2), author: MARVIN },
      { id: 3, comment: "- [x] Confirmed on Android too\n- [ ] Check long-press delay", created: iso(0, 1), author: USERS[2] },
    ],
    2: [{ id: 4, comment: "I can sketch a blank slate with dashed border and rotated text.", created: iso(0, 2), author: USERS[2] }],
  };

  return state;
}

let state = createSeed();

function reset() {
  state = createSeed();
}

function json(res, body, status = 200) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}
function page(res, items) {
  json(res, { items, total_pages: 1 });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function serveStatic(req, res, pathname) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  try { rel = decodeURIComponent(rel); } catch {}
  let fp = join(DIST, rel);
  if (!fp.startsWith(DIST)) fp = join(DIST, "index.html");
  let st = null;
  try { st = await stat(fp); } catch {}
  if (!st || !st.isFile()) {
    fp = join(DIST, "index.html");
  }
  let data;
  try {
    data = await readFile(fp);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": MIME[extname(fp)] || "application/octet-stream",
    "Content-Length": data.length,
  });
  res.end(req.method === "HEAD" ? undefined : data);
}

async function handleApi(req, res, path) {
  const method = req.method || "GET";

  if (path === "/user" && method === "GET") return json(res, MARVIN);
  if (path === "/user/token/refresh" && method === "POST") return json(res, { token: "mock-token" });
  if (path === "/login" && method === "POST") return json(res, { token: "mock-token" });
  if (path === "/logout" && method === "POST") return json(res, {});

  if (path === "/projects") {
    if (method === "GET") return page(res, state.projects);
    if (method === "POST") {
      const body = await readBody(req);
      const project = { id: ++state.nextId, title: body.title || "New board", description: body.description || "" };
      state.projects.push(project);
      state.views.push({ id: ++state.nextId, title: "Kanban", project_id: project.id, view_kind: "kanban", default_bucket_id: 0, done_bucket_id: 0 });
      return json(res, project);
    }
  }

  let m;

  if ((m = path.match(/^\/projects\/(\d+)\/views$/)) && method === "GET") {
    return page(res, state.views.filter((v) => v.project_id === +m[1]));
  }
  if ((m = path.match(/^\/projects\/(\d+)\/views\/(\d+)$/)) && method === "PATCH") {
    const view = state.views.find((v) => v.id === +m[2] && v.project_id === +m[1]);
    if (!view) return json(res, { detail: "Not found" }, 404);
    Object.assign(view, await readBody(req));
    return json(res, view);
  }
  if ((m = path.match(/^\/projects\/(\d+)\/views\/(\d+)\/buckets\/tasks$/)) && method === "GET") {
    const list = state.buckets
      .filter((b) => b.project_view_id === +m[2])
      .map((b) => ({ ...b, count: (b.tasks || []).length }));
    return page(res, list);
  }
  if ((m = path.match(/^\/projects\/(\d+)\/views\/(\d+)\/buckets$/))) {
    if (method === "GET") {
      const list = state.buckets
        .filter((b) => b.project_view_id === +m[2])
        .map((b) => ({ ...b, count: (b.tasks || []).length }));
      return page(res, list);
    }
    if (method === "POST") {
      const body = await readBody(req);
      const siblings = state.buckets.filter((b) => b.project_view_id === +m[2]);
      const bucket = {
        id: ++state.nextId,
        title: body.title || "New column",
        project_view_id: +m[2],
        position: siblings.length + 1,
        count: 0,
        tasks: [],
      };
      state.buckets.push(bucket);
      return json(res, bucket);
    }
  }
  if ((m = path.match(/^\/projects\/(\d+)\/views\/(\d+)\/buckets\/(\d+)\/tasks$/)) && method === "PUT") {
    const body = await readBody(req);
    const view = state.views.find((v) => v.id === +m[2] && v.project_id === +m[1]);
    const bucket = state.buckets.find((b) => b.id === +m[3] && b.project_view_id === +m[2]);
    if (bucket) {
      for (const b of state.buckets) b.tasks = (b.tasks || []).filter((t) => t.id !== body.task_id);
      const t = state.tasks.find((x) => x.id === body.task_id);
      if (t) {
        if (view) t.project_id = view.project_id;
        t.bucket_id = bucket.id;
        bucket.tasks = [...(bucket.tasks || []), t];
      }
    }
    return json(res, {});
  }
  if ((m = path.match(/^\/projects\/(\d+)\/views\/(\d+)\/buckets\/(\d+)$/))) {
    const bucket = state.buckets.find((b) => b.id === +m[3]);
    if (method === "DELETE") {
      state.buckets = state.buckets.filter((b) => b.id !== +m[3]);
      return json(res, {});
    }
    if (!bucket) return json(res, { detail: "Not found" }, 404);
    if (method === "PUT") {
      Object.assign(bucket, await readBody(req));
    }
    return json(res, bucket);
  }
  if ((m = path.match(/^\/projects\/(\d+)\/tasks$/))) {
    const pid = +m[1];
    if (method === "GET") return page(res, state.tasks.filter((t) => t.project_id === pid));
    if (method === "POST") {
      const body = await readBody(req);
      const now = new Date().toISOString();
      const t = {
        id: ++state.nextId,
        title: body.title || "New card",
        description: body.description || "",
        project_id: pid,
        done: false,
        due_date: body.due_date ?? "",
        priority: body.priority ?? 0,
        is_favorite: false,
        labels: body.labels ?? null,
        assignees: body.assignees ?? null,
        attachments: null,
        created_by: MARVIN,
        updated: now,
        created: now,
      };
      state.tasks.unshift(t);
      return json(res, t);
    }
  }
  if ((m = path.match(/^\/tasks\/(\d+)$/))) {
    const tid = +m[1];
    const task = state.tasks.find((t) => t.id === tid);
    if (!task) return json(res, { detail: "Not found" }, 404);
    if (method === "GET") return json(res, task);
    if (method === "PUT") {
      const body = await readBody(req);
      if (body.project_id !== undefined && body.project_id !== task.project_id) {
        // Moving boards detaches the card from every bucket of the old board.
        for (const b of state.buckets) {
          const view = state.views.find((v) => v.id === b.project_view_id);
          if (!view || view.project_id !== body.project_id) {
            b.tasks = (b.tasks || []).filter((t) => t.id !== tid);
          }
        }
        task.bucket_id = 0;
      }
      Object.assign(task, body, { updated: new Date().toISOString() });
      return json(res, task);
    }
    if (method === "DELETE") {
      state.tasks = state.tasks.filter((t) => t.id !== tid);
      for (const b of state.buckets) b.tasks = (b.tasks || []).filter((t) => t.id !== tid);
      delete state.comments[tid];
      state.subscriptions.delete(tid);
      return json(res, {});
    }
  }
  if ((m = path.match(/^\/tasks\/(\d+)\/comments$/))) {
    const tid = +m[1];
    if (method === "GET") return page(res, state.comments[tid] ?? []);
    if (method === "POST") {
      const body = await readBody(req);
      const comment = { id: ++state.nextId, comment: body.comment || "", created: new Date().toISOString(), author: MARVIN };
      (state.comments[tid] ??= []).push(comment);
      return json(res, comment);
    }
  }
  if ((m = path.match(/^\/tasks\/(\d+)\/labels\/bulk$/)) && method === "PUT") {
    const body = await readBody(req);
    const task = state.tasks.find((t) => t.id === +m[1]);
    if (task) task.labels = state.labels.filter((l) => (body.label_ids || []).includes(l.id));
    return json(res, {});
  }
  if ((m = path.match(/^\/tasks\/(\d+)\/assignees(?:\/(\d+))?$/))) {
    const task = state.tasks.find((t) => t.id === +m[1]);
    if (task) {
      if (method === "POST") {
        const body = await readBody(req);
        const user = USERS.find((u) => u.id === body.user_id);
        if (user && !(task.assignees || []).some((a) => a.id === user.id)) {
          task.assignees = [...(task.assignees || []), user];
        }
      }
      if (method === "DELETE" && m[2]) {
        task.assignees = (task.assignees || []).filter((a) => a.id !== +m[2]);
      }
    }
    return json(res, {});
  }
  if (path === "/labels") {
    if (method === "GET") return page(res, state.labels);
    const body = await readBody(req);
    const label = { id: ++state.nextId, title: body.title || "tag", hex_color: "89b4fa" };
    state.labels.push(label);
    return json(res, label);
  }
  if (path === "/notifications") {
    if (method === "GET") return page(res, state.notifications);
    if (method === "POST") {
      state.notifications.forEach((n) => (n.read = true));
      return json(res, {});
    }
  }
  if ((m = path.match(/^\/subscriptions\/task\/(\d+)$/))) {
    const tid = +m[1];
    if (method === "GET") {
      const subscribed = state.subscriptions.has(tid);
      return json(res, { subscribed, type: subscribed ? 1 : 0 });
    }
    if (method === "POST") {
      state.subscriptions.add(tid);
      return json(res, {});
    }
    if (method === "DELETE") {
      state.subscriptions.delete(tid);
      return json(res, {});
    }
  }
  if (path.startsWith("/subscriptions/")) return json(res, {});

  return json(res, { detail: "Mock: unknown " + method + " " + path }, 404);
}

export function startMockServer(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = url.pathname;
      if (pathname.startsWith("/api/v2/")) {
        await handleApi(req, res, pathname.slice("/api/v2".length));
        return;
      }
      if (req.method === "GET" || req.method === "HEAD") {
        await serveStatic(req, res, pathname);
        return;
      }
      res.writeHead(405, { "Content-Type": "text/plain" });
      res.end("Method not allowed");
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: err instanceof Error ? err.message : "Server error" }));
    }
  });

  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      resolvePromise({ server, url: "http://127.0.0.1:" + actualPort, reset });
    });
  });
}
