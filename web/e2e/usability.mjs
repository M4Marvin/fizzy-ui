import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startMockServer } from "./mock-server.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const SHOT_DIR = resolve(REPO_ROOT, ".fleet/final-verify");

async function loadChromium() {
  try {
    const mod = await import("/home/marvin/.local/share/mise/installs/npm-playwright/1.64.1/node_modules/playwright/index.mjs");
    if (mod.chromium) return mod.chromium;
  } catch {
    // fall through to package resolution
  }
  const mod = await import("playwright");
  return mod.chromium;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function trackErrors(page) {
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push("console: " + msg.text());
  });
  page.on("pageerror", (err) => {
    errors.push("pageerror: " + (err && err.message ? err.message : String(err)));
  });
  page.on("requestfailed", (req) => {
    errors.push("requestfailed: " + req.url() + " " + (req.failure()?.errorText || ""));
  });
  page.on("response", (res) => {
    if (res.status() >= 400) errors.push("http " + res.status() + ": " + res.url());
  });
  return errors;
}

async function overflowInfo(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
}

function assertNoHorizontalOverflow(info, label) {
  assert(
    info.docScrollWidth <= info.innerWidth + 1 && info.bodyScrollWidth <= info.innerWidth + 1,
    label + " horizontal overflow: " + JSON.stringify(info)
  );
}

async function checkInputFontSizes(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("input, select")) {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (rect.width > 0 && rect.height > 0 && cs.display !== "none" && cs.visibility !== "hidden") {
        const size = Number.parseFloat(cs.fontSize);
        if (!(size >= 16)) {
          out.push({
            tag: el.tagName,
            type: el.getAttribute("type"),
            id: el.id,
            fontSize: cs.fontSize,
            className: String(el.className).slice(0, 120),
          });
        }
      }
    }
    return out;
  });
  assert(bad.length === 0, label + " inputs/selects below 16px: " + JSON.stringify(bad));
}

async function gotoBoard(page, base, pid = 1) {
  await page.goto(base + "/#/board/" + pid, { waitUntil: "load" });
  await page.locator("#l2-card-" + (pid === 1 ? 1 : 20)).waitFor({ state: "visible" });
}

async function openCardDesktop(page, tid) {
  await page.locator("#l2-card-" + tid).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

const chromium = await loadChromium();
const mock = await startMockServer(0);
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = mock.url;

async function withPage(viewport, fn, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  const page = await context.newPage();
  try {
    return await fn(page, context);
  } finally {
    await context.close();
  }
}

const results = [];

async function test(name, fn) {
  mock.reset();
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log("PASS " + name + " (" + (Date.now() - started) + "ms)");
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - started, error: err });
    console.error("FAIL " + name + ": " + (err && err.stack ? err.stack : String(err)));
  }
}

// Test 1 (H1 / Inv#8): mobile card dialog has a bottom action bar and no overflow.
await test("T1 mobile bottom action bar visible with Edit/Done/Move/More >=36px", async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await gotoBoard(page, base, 1);
    await page.locator("#l2-card-1").click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor({ state: "visible" });

    for (const label of ["Edit", "Done", "Move", "More"]) {
      const btn = dialog.locator('button[aria-label="' + label + '"]');
      await btn.waitFor({ state: "visible" });
      assert(await btn.isVisible(), "mobile action button hidden: " + label);
      const box = await btn.boundingBox();
      assert(box, "no bounding box for " + label);
      assert(box.width >= 36 && box.height >= 36, label + " touch target too small: " + JSON.stringify(box));
    }
    assertNoHorizontalOverflow(await overflowInfo(page), "mobile card dialog");
  });
});

// Test 2 (H3): edit title + checklist toggle both persist after reload.
await test("T2 title edit and checklist toggle both persist", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    const dialog = await openCardDesktop(page, 1);
    await dialog.getByRole("button", { name: /^Edit/ }).click();
    await page.locator("#title").waitFor({ state: "visible" });
    await page.locator("#title").fill("Edited card title");

    const checkbox = dialog.locator('ol input[type="checkbox"]').nth(1);
    assert(!(await checkbox.isChecked()), "expected second checklist step to start unchecked");
    const firstPut = page.waitForResponse(
      (r) => r.url().endsWith("/api/v2/tasks/1") && r.request().method() === "PUT"
    );
    await checkbox.click();
    await firstPut;
    await page.waitForFunction(() => {
      const boxes = document.querySelectorAll('[role="dialog"] ol input[type="checkbox"]');
      return boxes.length > 1 && boxes[1].checked;
    });

    const savePut = page.waitForResponse(
      (r) => r.url().endsWith("/api/v2/tasks/1") && r.request().method() === "PUT"
    );
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await savePut;
    await page.locator("#title").waitFor({ state: "hidden" });
    await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "hidden" });

    await page.reload({ waitUntil: "load" });
    await page.locator("#l2-card-1").waitFor({ state: "visible" });
    const reopened = await openCardDesktop(page, 1);
    await reopened.getByRole("heading", { name: "Edited card title" }).waitFor({ state: "visible" });
    const persisted = await reopened.locator('ol input[type="checkbox"]').nth(1).isChecked();
    assert(persisted, "checklist toggle did not persist after reload/reopen");
  });
});

// Test 3 (H4): orphan open tasks in Maybe? look open, not done.
await test("T3 orphan open tasks in Maybe? have no completed styling", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    const maybe = page
      .locator("section")
      .filter({ has: page.locator("h2", { hasText: "Maybe?" }) })
      .first();
    await maybe.waitFor({ state: "visible" });

    for (const tid of [11, 12]) {
      const card = page.locator("#l2-card-" + tid).locator("xpath=ancestor::article");
      await card.waitFor({ state: "visible" });
      const toggle = card.getByRole("button", { name: /^Mark task done:/ });
      assert(await toggle.isVisible(), "orphan task " + tid + " does not have open toggle");
      assert(
        (await card.getByText("Done", { exact: true }).count()) === 0,
        "orphan task " + tid + " is rendered with a Done badge"
      );
      const deco = await page
        .locator("#l2-card-" + tid + " > span")
        .first()
        .evaluate((el) => getComputedStyle(el).textDecorationLine);
      assert(!deco.includes("line-through"), "orphan task " + tid + " has line-through: " + deco);
    }
  });
});

// Test 4 (H5): filter also filters the Done stage.
await test("T4 filter hides non-matching Done cards", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    await page.locator("#l2-card-9").waitFor({ state: "visible" });
    await page.locator("#l2-card-10").waitFor({ state: "visible" });

    await page.locator("#l2-filter").fill("Kanban");
    await page.waitForFunction(
      () =>
        document.querySelector("#l2-card-9") !== null &&
        document.querySelector("#l2-card-10") === null
    );
    const doneSection = page.locator("section").filter({ has: page.locator("#l2-group-done") });
    assert(
      (await doneSection.getByText("Kanban filter does not hide done cards").count()) === 1,
      "matching Done card missing after filter"
    );
    assert(
      (await doneSection.getByText("Deploy smoke test notes").count()) === 0,
      "non-matching Done card remained after filter"
    );

    await page.locator("#l2-filter").fill("Deploy");
    await page.waitForFunction(
      () =>
        document.querySelector("#l2-card-10") !== null &&
        document.querySelector("#l2-card-9") === null
    );
    assert(
      (await doneSection.getByText("Deploy smoke test notes").count()) === 1,
      "Deploy Done card missing after filtering Deploy"
    );
    assert(
      (await doneSection.getByText("Kanban filter does not hide done cards").count()) === 0,
      "Kanban Done card remained after filtering Deploy"
    );
  });
});

// Test 5 (H6 / L13): changing boards resets the filter without an unknown-board flash.
await test("T5 switching boards resets filter and never flashes Unknown board", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    await page.locator("#l2-filter").fill("Kanban");
    await page.waitForFunction(() => document.querySelector("#l2-card-1") === null);

    await page.evaluate(() => {
      window.__sawUnknownBoard = false;
      const check = () => {
        const text = document.body ? document.body.innerText : "";
        if (text.includes("Unknown board") || text.includes("Board not found")) {
          window.__sawUnknownBoard = true;
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.__unknownObserver = observer;
      check();
    });

    await page.locator("aside").getByRole("button", { name: "Personal", exact: true }).click();
    await page.locator("#l2-card-20").waitFor({ state: "visible" });
    await page.waitForFunction(() => location.hash === "#/board/2");

    const filterValue = await page.locator("#l2-filter").inputValue();
    assert(filterValue === "", "filter did not reset on board switch: " + JSON.stringify(filterValue));
    const sawUnknown = await page.evaluate(() => {
      window.__unknownObserver?.disconnect();
      return window.__sawUnknownBoard;
    });
    assert(sawUnknown === false, "Unknown board / Board not found flashed during switch");
    assert(
      (await page.getByText("Unknown board").count()) === 0 &&
        (await page.getByText("Board not found").count()) === 0,
      "unknown board message present after switch"
    );
  });
});

// Test 6 (H2 / Inv#3): New card on workspace views opens Add Card with explicit board selector.
await test("T6 New card on Assigned/Golden/Added opens dialog with Board selector", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    for (const route of ["#/assigned", "#/golden", "#/added"]) {
      await page.goto(base + "/" + route, { waitUntil: "load" });
      const newCard = page.getByRole("button", { name: "New card", exact: true });
      await newCard.waitFor({ state: "visible" });
      await newCard.click();

      const dialog = page.locator('[role="dialog"]');
      await dialog.getByRole("heading", { name: "Add card" }).waitFor({ state: "visible" });
      const boardSelect = dialog.locator("#add-card-board");
      await boardSelect.waitFor({ state: "visible" });
      assert(await boardSelect.isEnabled(), route + " board selector disabled");
      const options = await boardSelect.locator("option").allTextContents();
      for (const title of ["Product", "Personal", "Home Lab"]) {
        assert(options.includes(title), route + " board selector missing " + title + ": " + JSON.stringify(options));
      }

      await page.keyboard.press("Escape");
      await dialog.getByRole("heading", { name: "Add card" }).waitFor({ state: "hidden" });
    }
  });
});

// Test 7 (H7): modifier shortcuts do not hijack copy; f/c/Escape work.
await test("T7 Ctrl/Meta+C ignored, f focuses filter, c opens Add Card, Escape closes", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    await page.keyboard.press("Control+c");
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, "Control+C opened a dialog");
    await page.keyboard.press("Meta+c");
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, "Meta+C opened a dialog");

    await page.keyboard.press("f");
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === "l2-filter");

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.waitForFunction(() => document.activeElement === document.body);

    await page.keyboard.press("c");
    const dialog = page.locator('[role="dialog"]');
    await dialog.getByRole("heading", { name: "Add card" }).waitFor({ state: "visible" });

    await page.keyboard.press("Escape");
    await dialog.getByRole("heading", { name: "Add card" }).waitFor({ state: "hidden" });
  });
});

// Test 8 (Inv#5 / Inv#6): one-click Done toggles immediately with an Undo toast.
await test("T8 row Done circle toggles immediately and Undo restores open", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    const toggle = page.locator('button[aria-label="Mark task done: Fix drag-and-drop on touch devices"]');
    await toggle.waitFor({ state: "visible" });

    const putDone = page.waitForResponse(
      (r) => r.url().endsWith("/api/v2/tasks/1") && r.request().method() === "PUT"
    );
    await toggle.click();
    await page.waitForFunction(
      () => document.querySelector('button[aria-label^="Reopen task: Fix drag-and-drop on touch devices"]') !== null
    );
    await putDone;
    const toast = page.locator("[data-toast-root]");
    await toast.getByText("Marked done").waitFor({ state: "visible" });
    const undo = toast.getByRole("button", { name: "Undo" });
    await undo.waitFor({ state: "visible" });

    const putReopen = page.waitForResponse(
      (r) => r.url().endsWith("/api/v2/tasks/1") && r.request().method() === "PUT"
    );
    await undo.click();
    await putReopen;
    await page.waitForFunction(
      () => document.querySelector('button[aria-label^="Mark task done: Fix drag-and-drop on touch devices"]') !== null
    );
  });
});

// Test 9 (Inv#5): delete in CardDialog is deferred, has Undo, no window.confirm.
await test("T9 CardDialog delete has no confirm, shows Undo, Undo cancels deletion", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    await gotoBoard(page, base, 1);
    const dialog = await openCardDesktop(page, 2);
    await page.evaluate(() => {
      window.__confirmCount = 0;
      window.confirm = () => {
        window.__confirmCount++;
        return true;
      };
    });

    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByText(/Deleting/).waitFor({ state: "visible" });
    const undo = dialog.getByRole("button", { name: "Undo", exact: true });
    await undo.waitFor({ state: "visible" });
    assert((await page.evaluate(() => window.__confirmCount)) === 0, "window.confirm was called");

    await undo.click();
    await dialog.getByText(/Deleting/).waitFor({ state: "hidden" });
    await dialog.getByRole("heading", { name: "Board empty state needs illustration" }).waitFor({ state: "visible" });

    await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.locator("#l2-card-2").waitFor({ state: "visible" });
  });
});

// Test 10 (M12/M13/H10): theme, grayscale, 16px controls, overflow, zero runtime errors + screenshots.
await test("T10 theme, grayscale, 16px inputs, overflow, zero runtime errors, screenshots", async () => {
  await mkdir(SHOT_DIR, { recursive: true });

  await withPage({ width: 1440, height: 900 }, async (page) => {
    const errors = trackErrors(page);
    await gotoBoard(page, base, 1);

    const viewGroup = page.getByRole("group", { name: "View" });
    const listButton = viewGroup.getByRole("button", { name: "List", exact: true });
    const boardButton = viewGroup.getByRole("button", { name: "Board", exact: true });
    await listButton.click();
    await page.waitForFunction(() => document.querySelector("#kanban-col-done") === null);
    await page.waitForFunction(() => document.querySelector("#l2-card-1") !== null);
    assert((await listButton.getAttribute("aria-pressed")) === "true", "List view toggle did not activate");
    assert((await boardButton.getAttribute("aria-pressed")) === "false", "Board view toggle stayed active in list view");
    assertNoHorizontalOverflow(await overflowInfo(page), "desktop list view");
    await checkInputFontSizes(page, "desktop list view");
    await boardButton.click();
    await page.locator("#kanban-col-done").waitFor({ state: "visible" });
    assert((await boardButton.getAttribute("aria-pressed")) === "true", "Board view toggle did not activate");
    assert((await listButton.getAttribute("aria-pressed")) === "false", "List view toggle stayed active in board view");

    const themeGroup = page.getByRole("group", { name: "Theme" });
    await themeGroup.getByRole("button", { name: "Light", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    await page.waitForTimeout(100);
    await page.screenshot({ path: resolve(SHOT_DIR, "desktop-light.png") });

    await themeGroup.getByRole("button", { name: "Dark", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    await page.waitForTimeout(100);
    await page.screenshot({ path: resolve(SHOT_DIR, "desktop-dark.png") });

    assertNoHorizontalOverflow(await overflowInfo(page), "desktop board");
    await checkInputFontSizes(page, "desktop board");

    await page.goto(base + "/?grayscale=1#/board/1", { waitUntil: "load" });
    await page.locator("#l2-card-1").waitFor({ state: "visible" });
    await page.waitForFunction(() =>
      document.documentElement.classList.contains("grayscale-audit")
    );
    assert(
      await page.evaluate(() => document.documentElement.classList.contains("grayscale-audit")),
      "?grayscale=1 did not apply .grayscale-audit"
    );
    await page.screenshot({ path: resolve(SHOT_DIR, "desktop-grayscale.png") });

    assertNoHorizontalOverflow(await overflowInfo(page), "desktop grayscale board");
    await checkInputFontSizes(page, "desktop grayscale board");
    assert(errors.length === 0, "desktop runtime errors: " + JSON.stringify(errors));
  });

  await withPage({ width: 390, height: 844 }, async (page) => {
    const errors = trackErrors(page);
    await gotoBoard(page, base, 1);
    await page.locator("#l2-card-1").evaluate((el) =>
      el.scrollIntoView({ behavior: "instant", inline: "center", block: "nearest" })
    );
    await page.waitForTimeout(150);
    assertNoHorizontalOverflow(await overflowInfo(page), "mobile board");
    await checkInputFontSizes(page, "mobile board");
    await page.screenshot({ path: resolve(SHOT_DIR, "mobile-board.png") });

    await page.locator("#l2-card-1").click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor({ state: "visible" });
    assertNoHorizontalOverflow(await overflowInfo(page), "mobile card dialog");
    await page.screenshot({ path: resolve(SHOT_DIR, "mobile-card-dialog.png") });
    assert(errors.length === 0, "mobile runtime errors: " + JSON.stringify(errors));
  });
});

// Test 11: moving a Done card to an open column or another board clears done and persists.
await test("T11 Done card moves to open column and to another board persistently", async () => {
  await withPage({ width: 1440, height: 900 }, async (page) => {
    const isInStages = () => {
      const doneCol = document.querySelector("#kanban-col-done");
      const openCol = [...document.querySelectorAll("section")].find(
        (s) => s.querySelector("h2")?.textContent?.trim() === "In Progress"
      );
      return !!doneCol && !doneCol.querySelector("#l2-card-9") && !!openCol && !!openCol.querySelector("#l2-card-9");
    };

    await gotoBoard(page, base, 1);
    await page.locator("#kanban-col-done").waitFor({ state: "visible" });

    // (a) Done -> In Progress via CardDialog, then reload to prove persistence.
    const dialog = await openCardDesktop(page, 9);
    const placeResp = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v2/projects/1/views/1001/buckets/103/tasks") &&
        r.request().method() === "PUT"
    );
    await dialog.getByRole("button", { name: "In Progress", exact: true }).click();
    await placeResp;
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(isInStages);

    await page.reload({ waitUntil: "load" });
    await page.locator("#kanban-col-done").waitFor({ state: "visible" });
    await page.waitForFunction(isInStages);
    const card9 = page.locator("#l2-card-9").locator("xpath=ancestor::article");
    assert(
      (await card9.getByRole("button", { name: /^Mark task done:/ }).count()) === 1,
      "card 9 stayed done after moving to In Progress"
    );

    // (b) Done -> another board (Personal / Todo) via CardDialog.
    const dialog2 = await openCardDesktop(page, 10);
    await dialog2.locator('select[aria-label="Move to another board"]').selectOption({ label: "Personal" });
    await dialog2.getByRole("button", { name: "Todo", exact: true }).waitFor({ state: "visible" });
    const moveBoardResp = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v2/projects/2/views/1002/buckets/203/tasks") &&
        r.request().method() === "PUT"
    );
    await dialog2.getByRole("button", { name: "Todo", exact: true }).click();
    await moveBoardResp;
    await dialog2.waitFor({ state: "hidden" });
    await page.waitForFunction(() => location.hash === "#/board/2");

    await page.locator("#l2-card-20").waitFor({ state: "visible" });
    const todoCol = page
      .locator("section")
      .filter({ has: page.locator("h2", { hasText: "Todo" }) })
      .first();
    await todoCol.locator("#l2-card-10").waitFor({ state: "visible" });
    const movedCard = page.locator("#l2-card-10").locator("xpath=ancestor::article");
    assert(
      (await movedCard.getByRole("button", { name: /^Mark task done:/ }).count()) === 1,
      "card 10 stayed done after moving to Personal/Todo"
    );

    // Product no longer shows card 10 in Done (or anywhere).
    await page.goto(base + "/#/board/1", { waitUntil: "load" });
    await page.locator("#kanban-col-done").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("#l2-card-1") !== null);
    assert(
      (await page.locator("#kanban-col-done #l2-card-10").count()) === 0,
      "card 10 remained in Product Done after moving to another board"
    );
    assert((await page.locator("#l2-card-10").count()) === 0, "card 10 still present on Product board");
  });
});

await browser.close();
await new Promise((resolvePromise) => mock.server.close(resolvePromise));

const failed = results.filter((r) => !r.ok);
console.log("");
console.log("E2E summary: " + (results.length - failed.length) + "/" + results.length + " passed");
for (const r of results) console.log((r.ok ? "  PASS " : "  FAIL ") + r.name);
if (failed.length > 0) process.exit(1);
