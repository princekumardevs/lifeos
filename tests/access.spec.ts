import { expect, test } from "@playwright/test";
import { openMoreForMeasurement } from "./navigation";

const origin = "http://127.0.0.1:3128";

const emptyCareer = { applications: [], tasks: [] };

function emptyGoals() {
  const today = new Date(Date.now()+330*60000).toISOString().slice(0,10);
  return { today, goals:[], visions:[], tasks:[] };
}

test("configured root slash accepts same-origin posts and rejects foreign origins", async ({ request }) => {
  for (const path of ["/auth", "/api/tasks", "/api/habits", "/api/goals", "/api/journal", "/api/career", "/api/fittrack"]) {
    const denied = await request.post(origin + path, { headers: { origin: "https://foreign.invalid" } });
    expect(denied.status()).toBe(403);
    expect(denied.headers()["cache-control"]).toContain("no-store");
  }
  const login = await request.post(origin + "/auth", {
    headers: { origin }, form: {}, maxRedirects: 0,
  });
  expect(login.status()).toBe(303);
  const destination = new URL(login.headers().location);
  expect(destination.origin).toBe("http://127.0.0.1:1");
  expect(destination.searchParams.get("redirect_to")).toBe(origin + "/auth/callback");
  const callback = await request.get(origin + "/auth/callback", { maxRedirects: 0 });
  expect(callback.headers().location).toBe(origin + "/?error=login");
  const signedOut = await request.post(origin + "/api/tasks", { headers: { origin }, data: {} });
  expect(signedOut.status()).toBe(401);
  const habits = await request.post(origin + "/api/habits", { headers: { origin }, data: {} });
  expect(habits.status()).toBe(401);
  expect(habits.headers()["cache-control"]).toContain("private");
  const goals = await request.post(origin + "/api/goals", { headers: { origin }, data: {} });
  expect(goals.status()).toBe(401);
  expect(goals.headers()["cache-control"]).toContain("private");
  const journal = await request.post(origin + "/api/journal", { headers: { origin }, data: {} });
  expect(journal.status()).toBe(401);
  expect(journal.headers()["cache-control"]).toContain("private");
  const career = await request.post(origin + "/api/career", { headers: { origin }, data: {} });
  expect(career.status()).toBe(401);
  expect(career.headers()["cache-control"]).toMatch(/private.*no-store/);
  const health = await request.post(origin + "/api/fittrack", { headers: { origin } });
  expect(health.status()).toBe(401);
  expect(health.headers()["cache-control"]).toMatch(/private.*no-store/);
});

test("independent habit loading and failure; expired habit save removes all private content", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let fail = true;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname === "/api/tasks") {
      const {day} = route.request().postDataJSON().query;
      return route.fulfill({json:{active:[],completed:[],next:null,daily:{day,focus:{ids:[],version:0},finished:[]}}});
    }
    if (url.pathname === "/api/goals") return route.fulfill({json:emptyGoals()});
    if (url.pathname !== "/api/habits") return route.continue();
    expect(url.search).toBe("");
    await waiting;
    if (fail) return route.fulfill({status:503});
    const {day,change} = route.request().postDataJSON();
    if (change) return route.fulfill({status:401});
    return route.fulfill({json:{day,today:day,detail:null,habits:[],logs:[],corrections:[],streaks:null}});
  });
  await page.goto(origin);
  await expect(page.getByText("Loading habits…")).toBeVisible();
  await expect(page.getByLabel("Add task")).toBeEnabled();
  release();
  await expect(page.getByText(/Couldn’t refresh habits/)).toBeVisible();
  await expect(page.getByText(/No habits yet/)).toHaveCount(0);
  fail = false;
  await page.getByRole("button",{name:"Retry habits"}).click();
  await page.getByRole("button",{name:"Habits",exact:true}).click();
  await page.getByLabel("Add habit").click();
  await page.getByLabel("Habit name").fill("Synthetic private draft");
  await page.getByRole("button",{name:"Save"}).click();
  await expect(page.getByRole("heading",{name:"Sign in to LifeOS"})).toBeVisible();
  await expect(page.locator("dialog,.workspace")).toHaveCount(0);
});

test("loss of session during save removes the private workspace and draft", async ({ page }) => {
  let denied = 0;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/goals") return route.fulfill({json:emptyGoals()});
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname === "/api/habits") return route.fulfill({ status: 503 });
    if (url.pathname !== "/api/tasks") return route.continue();
    if (denied) return route.fulfill({ status: denied });
    const { day } = route.request().postDataJSON().query;
    return route.fulfill({ json: {
      active: [{ id: crypto.randomUUID(), title: "Synthetic task", done: false, version: 1,
        planned: day, time: null, cutoff: null, deadline: null }],
      completed: [], next: null, daily: { day, focus: { ids: [], version: 0 }, finished: [] },
    } });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: /^Synthetic task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Private draft");
  denied = 401;
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  await expect(page.locator("dialog, article")).toHaveCount(0);
  denied = 403;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
});

test("a lost habit response retries the same receipt", async ({ page }) => {
  const attempts: string[] = [];
  const id = crypto.randomUUID();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/tasks") {
      const {day} = route.request().postDataJSON().query;
      return route.fulfill({json:{active:[],completed:[],next:null,daily:{day,focus:{ids:[],version:0},finished:[]}}});
    }
    if (url.pathname === "/api/goals") return route.fulfill({json:emptyGoals()});
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname !== "/api/habits") return route.continue();
    const {day,change} = route.request().postDataJSON();
    if (change) {
      attempts.push(JSON.stringify(change));
      if (attempts.length === 1) return route.abort();
    }
    return route.fulfill({json:{day,today:day,detail:null,habits:[{
      id,name:"Water plants",kind:"boolean",description:null,start:day,retired:null,routine:"Morning",position:0,
      version:1,rules:[{effective:day,days:[1,2,3,4,5,6,7],target:null,unit:null}],
    }],logs:change ? [{id,day,result:"done",value:null,version:1}] : [],corrections:[],streaks:null}});
  });
  await page.goto(origin);
  await page.getByLabel("Complete Water plants").click();
  await page.getByRole("button",{name:"Retry habit save"}).click();
  await expect(page.getByLabel("Undo Water plants")).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
});

test("independent goal loading, retry identity and expired save remove the entire workspace",async({page})=>{
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  let fail=true;
  const attempts:string[]=[];
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    const {today:day}=emptyGoals();
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if(url.pathname==="/api/tasks") return route.fulfill({json:{active:[],completed:[],next:null,daily:{day,focus:{ids:[],version:0},finished:[]}}});
    if(url.pathname==="/api/habits") return route.fulfill({json:{day,today:day,detail:null,habits:[],logs:[],corrections:[],streaks:null}});
    if(url.pathname!=="/api/goals") return route.continue();
    expect(url.search).toBe("");
    await wait;
    if(fail) return route.fulfill({status:503});
    const {change}=route.request().postDataJSON();
    if(change){
      attempts.push(JSON.stringify(change));
      return attempts.length===1 ? route.abort() : route.fulfill({status:401});
    }
    return route.fulfill({json:emptyGoals()});
  });
  await page.goto(origin);
  await expect(page.getByText("Loading goals…")).toBeVisible();
  await expect(page.getByLabel("Add task")).toBeEnabled();
  release();
  await expect(page.getByText(/Couldn’t refresh goals/)).toBeVisible();
  fail=false;
  await page.getByText("Retry goals").click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button",{name:"Goals",exact:true}).click();
  await page.getByText("Add goal",{exact:true}).click();
  await page.getByLabel("Goal name").fill("Private synthetic");
  await page.getByLabel("Measure by").selectOption("milestone");
  await page.getByRole("button",{name:"Save"}).click();
  await page.getByRole("button",{name:"Retry save"}).click();
  await expect(page.getByRole("heading",{name:"Sign in to LifeOS"})).toBeVisible();
  await expect(page.locator("dialog,.workspace")).toHaveCount(0);
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
});

test("expired journal save removes private content and the open draft", async ({ page }) => {
  let writes = 0;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const { today: day } = emptyGoals();
    if (url.pathname === "/api/tasks") return route.fulfill({ json: { active: [], completed: [], next: null,
      daily: { day, focus: { ids: [], version: 0 }, finished: [] } } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: emptyGoals() });
    if (url.pathname === "/api/habits") return route.fulfill({ json: { day, today: day, detail: null, habits: [],
      logs: [], corrections: [], streaks: null } });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname !== "/api/journal") return route.continue();
    expect(url.search).toBe("");
    const body = route.request().postDataJSON();
    if (body.change) {
      writes++;
      return route.fulfill({ status: 401 });
    }
    return route.fulfill({ json: { view: "list", rows: [] } });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  await page.getByRole("button", { name: "Add journal entry", exact: true }).click();
  await page.getByLabel("Entry", { exact: true }).fill("Private synthetic draft");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  await expect(page.locator("dialog,.workspace")).toHaveCount(0);
  expect(writes).toBe(1);
});

test("weekly habit reads distinguish missing history, rest and unlogged days and enforce access loss", async ({ page }) => {
  const today = "2026-12-30";
  await page.clock.setFixedTime(new Date(`${today}T04:00:00Z`));
  const habit = { id: crypto.randomUUID(), version: 1, name: "Morning walk", description: null, kind: "boolean",
    routine: "Morning", position: 0, start: "2026-12-28", retired: null,
    rules: [{ effective: "2026-12-28", days: [1,3,5], unit: null, target: null }] };
  let status = 503;
  const reads: string[] = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/tasks") return route.fulfill({ json: { active: [], completed: [], next: null,
      daily: { day: today, focus: { ids: [], version: 0 }, finished: [] } } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: { today, goals: [], tasks: [], visions: [] } });
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname !== "/api/habits") return route.continue();
    const { day } = route.request().postDataJSON();
    if (day !== today) {
      reads.push(day);
      if (status !== 200) return route.fulfill({ status });
    }
    return route.fulfill({ json: { today, day, detail: null, habits: [habit], logs: [], corrections: [], streaks: null } });
  });
  await page.goto(origin);
  await expect(page.getByLabel("History for Morning walk")).toBeVisible();
  expect(reads).toEqual([]);
  await page.getByRole("button", { name: "Habits", exact: true }).click();
  const week = page.getByRole("group", { name: "Morning walk weekly history" });
  await expect(week.getByRole("img")).toHaveText(["!", "–", "?", "–", "·", "–", "–"]);
  expect(reads).toEqual(["2026-12-28"]);
  status = 200;
  await page.getByRole("button", { name: "Retry history" }).click();
  await expect(week.getByRole("img")).toHaveText(["?", "–", "?", "–", "·", "–", "–"]);
  status = 401;
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  await expect(page.locator(".workspace")).toHaveCount(0);
});

test("weekly history shares dates across habits, retries only failed reads and ignores late responses after denial", async ({ page }) => {
  const today = "2027-01-03";
  await page.clock.setFixedTime(new Date(`${today}T04:00:00Z`));
  const dates = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
  const habits = ["Walk", "Read"].map(name => ({
    id: crypto.randomUUID(), version: 1, name, description: null, kind: "boolean", routine: "Morning",
    position: 0, start: dates[0], retired: null,
    rules: [{ effective: dates[0], days: [1, 2, 3, 4, 5, 6, 7], unit: null, target: null }],
  }));
  const reads: string[] = [];
  let phase = "partial";
  let releaseOld!: () => void;
  const old = new Promise<void>(resolve => { releaseOld = resolve; });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = (input, options) => input === "/api/habits" ?
      fetch(input, { ...options, signal: null }).then(response => {
        if (response.headers.has("X-Late")) document.body.dataset.late = "yes";
        if (response.headers.has("X-Old")) document.body.dataset.old = "yes";
        return response;
      }) : fetch(input, options);
  });
  await page.route("**/api/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/tasks") return route.fulfill({ json: { active: [], completed: [], next: null,
      daily: { day: today, focus: { ids: [], version: 0 }, finished: [] } } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: { today, goals: [], tasks: [], visions: [] } });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    if (url.pathname !== "/api/habits") return route.fulfill({ status: 503 });
    const { day } = route.request().postDataJSON();
    reads.push(day);
    if (phase === "partial" && day === dates[0]) return route.fulfill({ status: 503 });
    if (phase === "pending" && day === dates[0]) {
      await old;
      return route.fulfill({ status: 401, headers: { "X-Old": "yes" } });
    }
    if (phase === "denied" && day === dates[0]) return route.fulfill({ status: 403 });
    const late = phase === "denied" && day === dates[1];
    if (late) await pending;
    const logs = phase === "retry" && day === dates[5]
      ? [{ id: habits[0].id, day, version: 1, result: "done", value: null }] : [];
    return route.fulfill({ headers: late ? { "X-Late": "yes" } : {}, json: {
      today, day, detail: null, habits, logs, corrections: [], streaks: null,
    } });
  });
  await page.goto(origin);
  await expect(page.getByLabel("History for Walk")).toBeVisible();
  expect(reads).toEqual([today]);
  await page.getByRole("button", { name: "Habits", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry history" });
  await expect(retry).toBeVisible();
  expect([...reads].sort()).toEqual([...dates, today]);
  phase = "retry";
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(reads.slice(7)).toEqual([dates[0]]);
  await page.getByRole("button", { name: "Previous day" }).click();
  const week = page.getByRole("group", { name: "Walk weekly history" });
  const outcomes = ["?", "?", "?", "?", "?", "✓", "?"];
  await expect(week.getByRole("img")).toHaveText(outcomes);
  expect(reads.slice(8)).toEqual([dates[5]]);
  await page.getByRole("button", { name: "Jump to today" }).click();
  await expect(week.getByRole("img")).toHaveText(outcomes);
  expect(reads.slice(9)).toEqual([today]);
  // A superseded refresh can still answer after switching weeks, even with abort ignored.
  phase = "pending";
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => reads.slice(10).sort()).toEqual([...dates, today]);
  await page.getByLabel("Habit date").fill("2026-12-27");
  await expect(week.getByRole("img")).toHaveText(Array(7).fill("–"));
  releaseOld();
  await expect(page.locator("body")).toHaveAttribute("data-old", "yes");
  await expect(week.getByRole("img")).toHaveText(Array(7).fill("–"));
  phase = "denied";
  await page.getByRole("button", { name: "Jump to today" }).click();
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  release();
  await expect(page.locator("body")).toHaveAttribute("data-late", "yes");
  await expect(page.locator(".workspace")).toHaveCount(0);
});

test("configured dock and More keep destinations and account controls reachable at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const { today: day } = emptyGoals();
    if (url.pathname === "/api/tasks") return route.fulfill({ json: { active: [], completed: [], next: null,
      daily: { day, focus: { ids: [], version: 0 }, finished: [] } } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: emptyGoals() });
    if (url.pathname === "/api/habits") return route.fulfill({ json: { day, today: day, detail: null, habits: [],
      logs: [], corrections: [], streaks: null } });
    if (url.pathname === "/api/journal") return route.fulfill({ json: { view: "list", rows: [] } });
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname === "/api/career") return route.fulfill({ json: emptyCareer });
    return route.continue();
  });
  await page.goto(origin);
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  expect(await page.locator("html").evaluate(el => el.scrollWidth)).toBe(320);
  const dock = page.getByRole("navigation", { name: "Quick access" });
  await expect(dock.getByRole("button")).toHaveCount(5);
  for (const [i, name] of ["Today", "Tasks", "Add task", "Habits", "More"].entries())
    await expect(dock.getByRole("button").nth(i)).toHaveAccessibleName(name);
  await openMoreForMeasurement(page);
  await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
  for (const button of [
    page.getByRole("button", { name: "Inbox", exact: true }),
    page.getByRole("button", { name: "Upcoming", exact: true }),
    page.getByRole("button", { name: "Health", exact: true }),
    page.getByRole("button", { name: "Career", exact: true }),
    page.getByRole("button", { name: "Goals", exact: true }),
    page.getByRole("button", { name: "Journal", exact: true }),
    page.getByRole("button", { name: "Refresh", exact: true }),
    page.getByRole("button", { name: /switch to light mode/i }),
    page.getByRole("button", { name: "Reminders", exact: true }),
    page.getByRole("button", { name: "Sign out", exact: true }),
  ]) {
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(48);
    expect(box!.height).toBeGreaterThanOrEqual(48);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(321);
  }
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();
  expect(await page.locator("html").evaluate(el => el.scrollWidth)).toBe(320);
});
