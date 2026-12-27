import { test, expect } from "@playwright/test";
test.beforeEach(async ({ context, request }) => {
  const response = await request.get("/api/tasks");
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3127"
      ? route.continue() : route.abort(),
  );
});
test("local capture and reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Local preview/).filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Test planner");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Add task" })).toBeFocused();
  await page.getByLabel("Toggle Test planner").click();
  await expect(page.getByLabel("Toggle Test planner")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.getByLabel("Toggle Test planner")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a failed initial load cannot show a clear day; retry restores the view", async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === "lifeos-local-v1") {
        indexedDB.open = open;
        throw new Error("Storage temporarily unavailable");
      }
      return open(name, version);
    };
  });
  await page.goto("/");
  await expect(page.getByText(/Unable to refresh/)).toBeVisible();
  await expect(page.getByText(/Your day is clear/)).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(/Your day is clear/)).toBeVisible();
});

test("failed saves retain every form field and retry successfully", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  const fields = [
    ["Task", "Keep this draft"], ["Plan date", "2026-01-01"], ["Plan time", "08:30"],
    ["Deadline date", "2026-01-02"], ["Deadline time", "10:00"],
  ];
  for (const [name, value] of fields) await page.getByLabel(name, { exact: true }).fill(value);
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      throw new Error("Storage temporarily unavailable");
    };
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Save not confirmed/)).toBeVisible();
  for (const [name, value] of fields) await expect(page.getByLabel(name, { exact: true })).toHaveValue(value);
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByLabel("Toggle Keep this draft")).toBeVisible();
  const row = page.getByRole("article").filter({ hasText: "Keep this draft" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Missed plan");
  await expect(row).toContainText("Overdue");
});

test("two tabs keep the winning edit and preserve the conflicting draft", async ({ page, context }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Original");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: /^Original / }).click();
  await page.getByLabel("Task", { exact: true }).fill("My draft");
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: /^Original / }).click();
  await other.getByLabel("Task", { exact: true }).fill("Other edit");
  await other.getByRole("button", { name: "Save" }).click();
  await expect(other.getByLabel("Toggle Other edit")).toBeVisible();
  await page.bringToFront();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Another edit was saved/)).toBeVisible();
  await expect(page.getByLabel("Task", { exact: true })).toHaveValue("My draft");
  await expect(page.getByLabel("Toggle Other edit")).toBeVisible();
});

test("previous preview tasks survive upgrade and completed history loads in pages", async ({ page }) => {
  await page.route("**/seed", (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
  await page.goto("/seed");
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const db = indexedDB.open("lifeos-local-v1", 1);
    db.onerror = () => reject(db.error);
    db.onupgradeneeded = () => {
      db.result.createObjectStore("requests");
      const store = db.result.createObjectStore("tasks", { keyPath: "id" });
      for (let i = 0; i < 36; i++) {
        store.put({
          id: crypto.randomUUID(), title: `Record ${i}`, done: i > 0, version: 4,
          planned: null, time: null, cutoff: null, deadline: null,
        });
      }
    };
    db.onsuccess = () => { db.result.close(); resolve(); };
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "All tasks", exact: true }).click();
  await expect(page.getByLabel("Toggle Record 0", { exact: true })).toBeVisible();
  const history = page.getByRole("region", { name: "Completed" }).getByRole("article");
  await expect(history).toHaveCount(30);
  await page.getByRole("button", { name: "Load older completed tasks" }).click();
  await expect(history).toHaveCount(35);
  await expect(page.getByRole("button", { name: "Load older completed tasks" })).toHaveCount(0);
});

test("resuming across IST midnight updates missed plans and date-only deadlines", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T18:29:59Z"));
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Year end");
  await page.getByLabel("Deadline date").fill("2026-12-31");
  await page.getByRole("button", { name: "Save" }).click();
  const entry = page.getByRole("button", { name: /^Year end/ });
  await expect(entry).toBeVisible();
  await expect(entry).not.toContainText("Overdue");
  await page.clock.setFixedTime(new Date("2026-12-31T18:30:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(entry).toContainText("Missed plan");
  await expect(entry).toContainText("Overdue");
});

test("theme persists and collapsed navigation stays usable across screen sizes", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /switch to light mode/i }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const inbox = page.getByRole("button", { name: "Inbox", exact: true });
  await inbox.press("Enter");
  await expect(inbox).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/No unplanned tasks/)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(inbox.getByText("Inbox")).toBeVisible();
  await page.getByRole("button", { name: /switch to dark mode/i }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByLabel("Plan date")).toHaveValue("");
  const title = "x".repeat(120);
  await page.getByLabel("Task", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save" }).click();
  const toggle = page.getByRole("button", { name: `Toggle ${title}` });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  expect(await html.evaluate((el) => el.scrollWidth)).toBe(320);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("keyboard capture validates in the sheet, protects edits and restores focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const add = page.getByRole("button", { name: "Add task" });
  await add.press("Enter");
  const editor = page.getByRole("dialog", { name: "Add task" });
  const title = editor.getByLabel("Task", { exact: true });
  await expect(title).toBeFocused();
  await title.fill("Draft");
  await editor.getByLabel("Deadline time").fill("12:00");
  await page.setViewportSize({ width: 360, height: 340 });
  const save = editor.getByRole("button", { name: "Save" });
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(editor.getByRole("alert")).toContainText("deadline date");
  await expect(editor.getByLabel("Deadline date", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await editor.getByRole("button", { name: "Keep editing" }).click();
  await expect(title).toHaveValue("Draft");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await editor.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("a failed refresh keeps the previous task and announces stale data until retry", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("Task", { exact: true }).fill("Still here");
  await page.getByRole("button", { name: "Save" }).click();
  const task = page.getByLabel("Toggle Still here");
  await expect(task).toBeVisible();
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      throw new Error("Storage temporarily unavailable");
    };
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("status")).toContainText("May be out of date");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("Unable to refresh");
  await expect(task).toBeVisible();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Last sync");
});
