import { expect, test, type Page } from "@playwright/test";
import type { Summary } from "../lib/fittrack";
import { navigate } from "./navigation";

const cloud = "http://127.0.0.1:3128";
const day = "2026-12-29", at = `${day}T13:00:00.000Z`;
const example: Summary = {
  schemaVersion: 1, scope: "server_only", source: "fittrack", date: day, generatedAt: at,
  block: { program: "hybrid", start: "2026-12-21", week: 2 },
  workout: { plan: { kind: "rest", key: "D7", name: "Recovery day", program: "hybrid" },
    state: "completed", reason: null },
  week: { start: "2026-12-28", end: "2027-01-03", completedSessions: 3, trainingDays: 2 },
  latestWeight: { kg: 63.4, date: "2026-12-27" },
  daily: { date: day, updatedAt: at, confirmationAt: at, steps: 0, sleepHours: 7.5,
    calories: 0, proteinG: null, caloriesComplete: true },
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function mock(page: Page, advanceClock = false) {
  const api = { calls: 0, status: 200, error: "", failTasks: false,
    data: structuredClone(example), hold: Promise.resolve() };
  if (advanceClock) await page.clock.install({ time: new Date(at) });
  else await page.clock.setFixedTime(new Date(at));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== cloud) return route.abort();
    if (url.pathname === "/auth") return route.fulfill({ status: 204 });
    if (url.pathname === "/api/tasks") {
      if (api.failTasks) return route.fulfill({ status: 503 });
      const { day } = request.postDataJSON().query;
      return route.fulfill({ json: { active: [], completed: [], next: null,
        daily: { day, focus: { ids: [], version: 0 }, finished: [] } } });
    }
    if (url.pathname === "/api/habits") return route.fulfill({ json: { day, today: day, detail: null, habits: [],
      logs: [], corrections: [], streaks: null } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: { today: day, goals: [], tasks: [], visions: [] } });
    if (url.pathname === "/api/career") return route.fulfill({ json: { applications: [], tasks: [] } });
    if (url.pathname !== "/api/fittrack") return route.continue();
    expect(request.method()).toBe("POST");
    expect(url.search).toBe("");
    expect(request.postData()).toBeNull();
    api.calls++;
    await api.hold;
    if (api.status !== 200) return route.fulfill({ status: api.status,
      headers: { "X-LifeOS-Error": api.error, "Retry-After": "30" } });
    return route.fulfill({ json: { origin: "https://fit.invalid", summary: api.data } });
  });
  return api;
}

test("preview remains disconnected throughout navigation and refresh", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:3127" || url.pathname === "/api/fittrack") {
      requests.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("/");
  await button(page, "Open Health").click();
  await expect(page.getByText(/disconnected in local preview/)).toBeVisible();
  await navigate(page, "Refresh");
  await button(page, "Today").click();
  await expect(page.locator(".today-health")).toContainText("Not configured");
  expect(requests).toEqual([]);
});

test("slow Health coalesces navigation and refresh without blocking Today; independent failure and recovery", async ({ page }) => {
  const api = await mock(page);
  let release!: () => void;
  api.hold = new Promise(resolve => { release = resolve; });
  api.status = 502;
  api.error = "credential";
  await page.goto(cloud);
  await expect.poll(() => api.calls).toBe(1);
  await expect(button(page, "Add task")).toBeEnabled();
  await expect(page.getByText(/No habits yet/)).toBeVisible();
  await navigate(page, "Refresh");
  await button(page, "Open Health").click();
  await expect(page.locator(".health-status")).toContainText("Loading");
  release();
  await expect(page.getByText(/rejected the integration/)).toBeVisible();
  expect(api.calls).toBe(1);
  api.status = 200;
  await button(page, "Retry Health").click();
  await expect(page.getByText("Rest · Recovery day")).toBeVisible();
  api.failTasks = true;
  await button(page, "Today").click();
  await navigate(page, "Refresh");
  await expect(page.getByText(/May be out of date/)).toBeVisible();
  await expect(button(page, "Open Health")).toContainText("Completed · 0 steps · 7.5 h sleep");
  api.failTasks = false;
  await button(page, "Daily review").click();
  await expect(page.locator(".today-health")).toHaveCount(0);
  await navigate(page, "Health");
  await expect(page.getByText("Rest · Recovery day")).toBeVisible();
  api.status = 401;
  await button(page, "Refresh Health").click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  await expect(page.locator(".workspace")).toHaveCount(0);
});

for (const scenario of ["navigate away and return", "disconnect and reconnect", "stay on Health"]) {
  test(`429 cooldown: ${scenario}, then retry explicitly`, async ({ page, context }) => {
    const api = await mock(page, true);
    await page.goto(cloud);
    await expect(button(page, "Open Health")).toContainText("Recovery day");
    await page.clock.pauseAt(new Date(Date.parse(at) + 60000));
    api.status = 429;
    await navigate(page, "Health");
    await page.clock.runFor(1);
    const status = page.locator(".health-status");
    await expect(status).toContainText("limiting requests");
    await expect(page.getByText(/Recovery day/)).toHaveCount(0);
    api.status = 200;
    if (scenario === "navigate away and return") {
      await navigate(page, "Goals");
      await expect(status).toHaveCount(0);
      await navigate(page, "Health");
    } else if (scenario === "disconnect and reconnect") {
      await context.setOffline(true);
      await expect(status).toContainText("Reconnect to refresh Health");
      await context.setOffline(false);
    }
    await expect(status).toContainText("limiting requests");
    await page.clock.runFor(29998);
    await navigate(page, "Refresh");
    await expect(button(page, "Retry Health")).toHaveCount(0);
    expect(api.calls).toBe(2);
    await page.clock.runFor(2);
    await expect(status).not.toContainText("Loading");
    await expect(button(page, "Retry Health")).toBeEnabled();
    await page.clock.fastForward(60000);
    expect(api.calls).toBe(2);
    await button(page, "Retry Health").click();
    await expect(status).toContainText("Connected");
    expect(api.calls).toBe(3);
  });
}

test("client timeout while consuming JSON is distinct from malformed JSON", async ({ page }) => {
  const api = await mock(page);
  await page.goto(cloud);
  await expect(button(page, "Open Health")).toContainText("Recovery day");
  await page.evaluate(() => {
    const fetch = window.fetch;
    const timeout = new AbortController();
    const original = AbortSignal.timeout;
    AbortSignal.timeout = () => timeout.signal;
    window.fetch = async (input, options) => {
      const response = await fetch(input, options);
      if (input !== "/api/fittrack") return response;
      AbortSignal.timeout = original;
      window.fetch = fetch;
      response.json = async () => {
        timeout.abort(new DOMException("Deadline", "TimeoutError"));
        throw options?.signal?.reason;
      };
      return response;
    };
  });
  await navigate(page, "Health");
  await expect(page.locator(".health-status")).toContainText("too long to respond");
  await expect(page.getByText(/Recovery day/)).toHaveCount(0);
  await page.route("**/api/fittrack", route => route.fulfill({ contentType: "application/json", body: "{" }), { times: 1 });
  await button(page, "Retry Health").click();
  await expect(page.locator(".health-status")).toContainText("invalid summary");
  await button(page, "Retry Health").click();
  await expect(page.getByText("Rest · Recovery day")).toBeVisible();
  expect(api.calls).toBe(3);
});

test("midnight invalidates prior day; explicit retry verifies new date and incomplete calories", async ({ page }) => {
  const api = await mock(page);
  await page.goto(cloud);
  await expect(button(page, "Open Health")).toContainText("Recovery day");
  await navigate(page, "Health");
  await expect(button(page, "Refresh Health")).toBeEnabled();
  const time = `${day}T18:30:00.000Z`;
  await page.clock.setFixedTime(new Date(time));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText(/dates don’t match/)).toBeVisible();
  await expect(page.getByText(/Recovery day/)).toHaveCount(0);
  api.data.date = "2026-12-30";
  api.data.generatedAt = time;
  api.data.daily = { ...api.data.daily!, date: api.data.date, calories: 1240, caloriesComplete: false };
  await button(page, "Retry Health").click();
  await expect(page.getByText(/Unconfirmed/)).toBeVisible();
  await expect(page.getByText("1,240 kcal")).toBeVisible();
  api.data.daily.steps = -1;
  await button(page, "Refresh Health").click();
  await expect(page.getByText(/invalid summary/)).toBeVisible();
  await expect(page.getByText("1,240 kcal")).toHaveCount(0);
});

test("a pending response that ignores cancellation cannot restore private data after logout", async ({ page }) => {
  const api = await mock(page);
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = (input, options) => input === "/api/fittrack" ?
      fetch(input, { ...options, signal: null }).then(response => {
        window.dispatchEvent(new Event("late-health"));
        return response;
      }) : fetch(input, options);
  });
  await page.goto(cloud);
  await expect(button(page, "Open Health")).toContainText("Recovery day");
  let release!: () => void;
  api.hold = new Promise(resolve => { release = resolve; });
  await navigate(page, "Health");
  await expect.poll(() => api.calls).toBe(2);
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  await page.evaluate(() => window.addEventListener("late-health", () => document.body.dataset.late = "yes"));
  release();
  await expect(page.locator("body")).toHaveAttribute("data-late", "yes");
  await expect(page.locator(".workspace")).toHaveCount(0);
  expect(await page.evaluate(async () => [await indexedDB.databases(), await caches.keys(),
    Object.keys(localStorage), Object.keys(sessionStorage)])).toEqual([[], [], [], []]);
});

for (const theme of ["dark", "light"]) test(`Health states, keyboard and responsive navigation · ${theme}`, async ({ page }) => {
  test.setTimeout(90000);
  const api = await mock(page);
  if (theme === "light") await page.context().addCookies([{ name: "lifeos-theme", value: theme, url: cloud }]);
  const directory = process.env.HEALTH_SCREENSHOTS;
  async function inspect(name: string) {
    for (const width of [320, 360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 960 });
      const overflow = await page.locator("html,.module-nav,.health,.health dl,.today-health").evaluateAll(
        nodes => nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
      expect(overflow, `${name} ${width}`).toEqual([]);
      if (width < 768) {
        await expect(page.locator(".dock button")).toHaveCount(5);
        for (const box of await page.locator(".dock button").evaluateAll(
          nodes => nodes.map(el => el.getBoundingClientRect().toJSON()))) {
          expect(box.width).toBeGreaterThanOrEqual(48);
          expect(box.height).toBeGreaterThanOrEqual(48);
          expect(box.right).toBeLessThanOrEqual(width);
        }
      }
      if (directory) await page.screenshot({ path: `${directory}/${theme}-${width}-${name}.png`,
        animations: "disabled", fullPage: true });
    }
  }
  let release!: () => void;
  api.hold = new Promise(resolve => { release = resolve; });
  await page.goto(cloud);
  await button(page, "More").press("Enter");
  await button(page, "Health").press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(".health-status")).toContainText("Loading");
  await inspect("loading");
  release();
  await expect(page.getByText("Rest · Recovery day")).toBeVisible();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();
  await expect(page.locator(".health dl").nth(1).locator("dd")).toHaveText(["3", "2"]);
  await expect(page.locator(".daily-metrics dd")).toHaveText(["0", "7.5 h", "0 kcal", "Not recorded"]);
  await expect(page.getByText(/Confirmed complete/)).toBeVisible();
  await expect(page.getByText(/Measured 27 Dec 2026/)).toBeVisible();
  await expect(page.locator(".workout dt")).toHaveText(["Scheduled", "Recorded state"]);
  await expect(page.locator(".workout dd")).toHaveText(["Rest · Recovery day", "Completed"]);
  await expect(page.locator(".daily-metrics [data-missing=true]")).toHaveText("Not recorded");
  await expect(page.getByRole("link", { name: "Open FitTrack" })).toHaveAttribute("href", "https://fit.invalid");
  await inspect("connected");
  await button(page, "Today").click();
  await expect(button(page, "Open Health")).toContainText("Recovery day");
  await inspect("today");
  api.data = { ...example, daily: null, latestWeight: null, block: null,
    workout: { plan: null, state: "unknown", reason: "no_recorded_work" } };
  await button(page, "Open Health").click();
  await expect(page.getByText(/without qualifying work/)).toBeVisible();
  await inspect("missing");
  api.status = 503;
  api.error = "source";
  await button(page, "Refresh Health").click();
  await expect(page.getByText(/Temporarily unavailable/)).toBeVisible();
  await expect(page.getByText(/Last successful refresh/)).toBeVisible();
  await expect(page.locator(".health dl")).toHaveCount(0);
  await inspect("failed");
  api.error = "configuration";
  await button(page, "Retry Health").press("Enter");
  await expect(page.getByText(/Not configured/)).toBeVisible();
  await inspect("disconnected");
});
