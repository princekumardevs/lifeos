import { expect, test, type Page } from "@playwright/test";
import { navigate } from "./navigation";

const button = (page: Page, name: string) => page.getByRole("button",{ name, exact:true });
const origin = "http://127.0.0.1:3127";
const clock = new Date("2028-02-29T08:00:00Z");
test.beforeEach(async ({ context, request, page }) => {
  page.setDefaultTimeout(8000);
  const response = await request.post("/api/goals",{headers:{origin}});
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(clock);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await navigate(page, "Goals");
  await expect(button(page,"Add goal")).toBeEnabled();
});

async function inspect(page: Page, name: string, section?: string) {
  for (const width of [360,390,768,1440]) {
    await page.setViewportSize({width,height:width>=768?950:844});
    await page.evaluate(selector => {
      if (selector) document.querySelector(selector)?.scrollIntoView({block:"start"});
      else window.scrollTo(0,0);
    },section);
    const issues = await page.evaluate(() => [...document.querySelectorAll("html,dialog,.editor-body,.goal-row,.vision-grid,.goal-card,.goal-filters,button")]
      .filter(node => node.scrollWidth > node.clientWidth + 1 || (innerWidth < 768 && node.matches("button") &&
        node.clientWidth && (node.getBoundingClientRect().width < 47.9 || node.getBoundingClientRect().height < 48)))
      .map(node=>node.className || node.textContent?.slice(0,30)));
    expect(issues,`${name} ${width}`).toEqual([]);
    if (process.env.LIFEOS_SCREENSHOTS) await page.screenshot({
      path:`${process.env.LIFEOS_SCREENSHOTS}/${width}-goal-${name}.png`, animations:"disabled",
    });
  }
}
async function save(page: Page) {
  await button(page,"Save").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function create(page: Page, name: string, numeric=false) {
  await button(page,"Add goal").click();
  await expect(page.getByLabel("Goal name")).toBeFocused();
  await page.getByLabel("Goal name").fill(name);
  if (numeric) {
    await page.getByLabel("Target value").fill("100");
    await page.getByLabel("Unit",{exact:true}).fill("km");
    await page.getByLabel("Start date").fill("2027-12-01");
    await page.getByLabel("Target date").fill("2029-06-30");
    await page.getByRole("dialog").getByLabel("Category").fill("Fitness");
    await page.getByLabel("Why this matters").fill("Explore the city on foot.");
    await page.locator(".editor-body").evaluate(e=>e.scrollTop=0);
    await inspect(page,"creation");
  } else await page.getByLabel("Measure by").selectOption("milestone");
  await save(page);
  await expect(page.getByRole("heading",{name})).toBeVisible();
}
async function fail(page: Page) {
  await page.evaluate(()=>{
    const open=indexedDB.open.bind(indexedDB);
    indexedDB.open=(name,version)=>{
      if(name==="lifeos-goals"){
        indexedDB.open=open;
        throw Error("Synthetic failure");
      }
      return open(name,version);
    };
  });
}
test("numeric evidence, corrections, locked fields, range review, board years, archive and restore",async({page})=>{
  test.setTimeout(90000);
  await expect(page.getByText(/No goals yet/)).toBeVisible();
  await inspect(page,"empty");
  await create(page,"Walk every neighbourhood",true);
  await expect(page.getByText(/Baseline 0 \//)).toBeVisible();
  for (const [day,value] of [["2028-01-11","12"],["2028-02-02","38"],["2028-02-29","120"]]) {
    await button(page,"Record progress").click();
    await page.getByLabel("Measurement (km)").fill(value);
    await page.getByLabel(/Observation date/).fill(day);
    await save(page);
  }
  await expect(page.getByText(/120% · Beyond target/)).toBeVisible();
  await button(page,"Correct").first().click();
  await page.getByLabel("Measurement (km)").fill("64");
  await page.getByLabel("Note").fill("Distance checked against the route.");
  await save(page);
  await expect(page.getByRole("progressbar")).toHaveAttribute("value","0.64");
  await page.getByText("Correction history").click();
  await expect(page.getByText(/120 km ·/)).toBeVisible();
  await inspect(page,"details");
  await inspect(page,"history",".goals section");
  await page.getByLabel("History from").fill("2028-02-01");
  await expect(button(page,"Correct")).toHaveCount(2);
  await button(page,"Edit goal").click();
  await expect(page.getByLabel("Baseline")).not.toBeEditable();
  await page.keyboard.press("Escape");
  await expect(button(page,"Edit goal")).toBeFocused();
  await button(page,"← Back to goals").click();
  await create(page,"Publish a field guide");
  await button(page,"Add milestone").click();
  await page.getByLabel("Milestone name").fill("Select photographs");
  await save(page);
  await button(page,"← Back to goals").click();
  await inspect(page,"overview");
  const toggle = page.getByRole("button", { name: /Search and filters/ });
  await expect(toggle).toBeHidden();
  await expect(page.getByLabel("Search goals")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Search goals")).toBeHidden();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Search goals")).toBeFocused();
  await page.getByLabel("Search goals").fill("neighbourhood");
  await toggle.press("Space");
  await expect(toggle).toContainText("Applied");
  await expect(page.getByLabel("Search goals")).toBeHidden();
  await expect(page.locator(".goal-card")).toHaveCount(1);
  await page.setViewportSize({ width: 1440, height: 950 });
  await expect(page.getByLabel("Search goals")).toHaveValue("neighbourhood");
  await button(page,"Vision board").click();
  await button(page,"Add vision statement").click();
  await page.getByLabel("Vision statement").fill("See more of the place I call home.");
  await save(page);
  await inspect(page,"board");
  await button(page,"Previous year").click();
  await expect(page.locator(".vision-card")).toHaveCount(1);
  await button(page,"Add vision statement").click();
  await page.getByLabel("Vision statement").fill("Make a start.");
  await save(page);
  await button(page,"Switch to light mode").click();
  await inspect(page,"previous-light");
  await button(page,"Next year").click();
  await expect(page.getByText("See more of the place I call home.")).toBeVisible();
  await page.locator(".vision-card").filter({hasText:"Walk every"}).click();
  await button(page,"Archive goal").click();
  await expect(button(page,"Restore goal")).toBeVisible();
  await page.reload();
  await navigate(page, "Goals");
  await page.getByRole("combobox",{name:"Status"}).selectOption("Archived");
  await page.locator(".goal-card").click();
  await button(page,"Restore goal").click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value","0.64");
  await expect(button(page,"Archive goal")).toBeVisible();
});

test("milestone transitions, order, Today, linked task and habit open from details",async({page})=>{
  test.setTimeout(60000);
  await button(page,"Today").click();
  await button(page,"Add task").click();
  await page.getByLabel("Task",{exact:true}).fill("Pick a venue");
  await save(page);
  await button(page,"Habits").click();
  await button(page,"Add habit").click();
  await page.getByLabel("Habit name").fill("Practice speaking");
  await save(page);
  await navigate(page, "Goals");
  await create(page,"Give a talk");
  await expect(page.getByText(/Progress unavailable/)).toBeVisible();
  for (const name of ["Outline the talk","Schedule rehearsal"]) {
    await button(page,"Add milestone").click();
    await page.getByLabel("Milestone name").fill(name);
    await page.getByLabel("Target date").fill("2028-03-10");
    await save(page);
  }
  await button(page,"Edit Schedule rehearsal").click();
  await page.getByLabel("Display order").fill("1");
  await save(page);
  await expect(page.getByText(/Next: Schedule/)).toBeVisible();
  await button(page,"Complete Schedule rehearsal").click();
  await expect(page.getByText("50%")).toBeVisible();
  await button(page,"Reopen Schedule rehearsal").click();
  await button(page,"Archive Schedule rehearsal").click();
  await page.getByText(/Archived milestones/).click();
  await button(page,"Restore Schedule rehearsal").click();
  await button(page,"Complete Outline the talk").click();
  await inspect(page,"milestones",".goals section");
  for(const label of ["Task · Pick a venue","Habit · Practice speaking"]) {
    await page.getByLabel("Existing task or habit").selectOption({label});
    await button(page,"Link").click();
    await expect(button(page,`Unlink ${label.split(" · ")[1]}`)).toBeVisible();
  }
  await expect(page.locator(".goal-source")).toHaveCount(2);
  await inspect(page,"links",".goals section:last-of-type");
  await page.locator(".goal-source").first().click();
  await expect(page.getByLabel("Task",{exact:true})).toHaveValue("Pick a venue");
  await page.keyboard.press("Escape");
  await page.locator(".goal-source").last().click();
  await expect(page.getByRole("heading",{name:"Practice speaking"})).toBeVisible();
  await button(page,"Today").click();
  await expect(page.getByText("Pick a venue",{exact:true})).toHaveCount(1);
  await expect(page.getByRole("heading",{name:"Next milestones"})).toBeVisible();
  await inspect(page,"today");
  await page.getByLabel("Toggle Pick a venue").click();
  await expect(page.getByLabel("Toggle Pick a venue")).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:/Schedule rehearsal/}).click();
  await expect(page.locator(".goal-source").first()).toContainText("Completed");
  await expect(page.getByText("50%")).toBeVisible();
  await button(page,"Unlink Pick a venue").click();
  await expect(page.locator(".goal-source")).toHaveCount(1);
  await page.locator(".goal-source").click();
  await button(page,"Retire habit").click();
  await page.getByRole("dialog").getByRole("button",{name:"Retire habit"}).click();
  await expect(page.getByText(/Retirement 1 Mar 2028/)).toBeVisible();
  await page.clock.setFixedTime(new Date("2028-03-01T08:00:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Habit date")).toHaveValue("2028-03-01");
  await navigate(page, "Goals");
  await page.locator(".goal-card").click();
  await expect(page.locator(".goal-source")).toContainText("Retired 1 Mar 2028");
  await button(page,"Unlink Practice speaking").click();
  await expect(page.locator(".goal-source")).toHaveCount(0);
});

test("keyboard, save failure, stale results and competing edits retain the draft",async({page,context})=>{
  test.setTimeout(60000);
  await expect(button(page,"Add goal")).toHaveCSS("transition-duration","0s");
  await create(page,"First draft");
  await button(page,"Edit goal").click();
  await page.getByLabel("Goal name").fill("Second draft");
  await fail(page);
  await button(page,"Save").click();
  await expect(page.getByText(/Goal save not confirmed/)).toBeVisible();
  await inspect(page,"error");
  await button(page,"Retry save").click();
  await expect(page.getByRole("heading",{name:"Second draft"})).toBeVisible();
  await fail(page);
  await navigate(page, "Refresh");
  await expect(page.getByText(/Last goal sync/)).toBeVisible();
  await inspect(page,"stale");
  await button(page,"Retry goals").click();
  await expect(page.getByText(/Last goal sync/)).toHaveCount(0);
  const other=await context.newPage();
  await other.clock.setFixedTime(clock);
  await other.goto("/");
  await navigate(other, "Goals");
  await other.locator(".goal-card").click();
  for(const p of [page,other]){
    await button(p,"Edit goal").click();
    await p.getByLabel("Goal name").fill(p===page?"Winner":"Keep me");
  }
  await save(page);
  await button(other,"Save").click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("Goal changed");
  await expect(other.getByLabel("Goal name")).toHaveValue("Keep me");
  await other.keyboard.press("Escape");
  await expect(button(other,"Keep editing")).toBeFocused();
  await button(other,"Discard").click();
  await expect(other.getByRole("heading",{name:"Winner"})).toBeVisible();
});
