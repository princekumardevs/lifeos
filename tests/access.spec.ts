import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:3128";

function emptyGoals() {
  const today = new Date(Date.now()+330*60000).toISOString().slice(0,10);
  return { today, goals:[], visions:[], tasks:[] };
}

test("configured root slash accepts same-origin posts and rejects foreign origins", async ({ request }) => {
  for (const path of ["/auth", "/api/tasks", "/api/habits", "/api/goals"]) {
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
});

test("independent habit loading and failure; expired habit save removes all private content", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let fail = true;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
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
