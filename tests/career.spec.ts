import { expect, test, type Page } from "@playwright/test";
import type { Application, CareerData } from "../lib/career";
import { navigate } from "./navigation";

const local = "http://127.0.0.1:3127", cloud = "http://127.0.0.1:3128";
const day = "2027-01-05", at = "2027-01-04T06:30:00Z";
const id = () => crypto.randomUUID();
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => ["Stage","Status","Requirement","LOI status","Activity status","Linked task"].includes(name)
  ? p.getByRole("combobox", { name, exact: true }) : p.getByLabel(name, { exact: true });
async function preview(page: Page) {
  await page.route("**/*", route => new URL(route.request().url()).origin === local ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/");
  await expect(page.getByText("No upcoming confirmed actions.")).toBeVisible();
}
async function create(page: Page, role: string) {
  await button(page, "Add application").press("Enter");
  await expect(field(page, "Organization")).toBeFocused();
  await field(page, "Organization").fill("Example Works");
  await field(page, "Role").fill(role);
  await field(page, "Stage").selectOption("Selected");
  await button(page, "Save").click();
  await expect(page.getByRole("heading", { name: `Example Works · ${role}` })).toBeVisible();
}

test("preview: parallel roles, keyboard, search, checklist, offer, reversible archive and reload", async ({ page }) => {
  await preview(page);
  await button(page,"More").press("Enter");
  await button(page,"Career").press("Enter");
  await button(page,"Add application").press("Enter");
  await field(page,"Role").fill("Draft");
  await page.keyboard.press("Escape");
  await expect(button(page,"Keep editing")).toBeFocused();
  await button(page,"Discard").press("Enter");
  await expect(button(page,"Add application")).toBeFocused();
  await create(page,"Analyst");
  await button(page,"Back to Overview").click();
  await create(page,"Developer");
  await button(page,"Edit application").click();
  await field(page,"Stage").selectOption("Interview");
  await button(page,"Save").click();
  await page.getByText("Application details & stage history").click();
  await expect(page.locator(".career li")).toHaveCount(2);
  await button(page,"Add requirement").click();
  await field(page,"Requirement").fill("Training approval");
  await field(page,"Confirmed due date · IST").fill(day);
  await button(page,"Save").click();
  await button(page,"Edit requirement: Training approval").click();
  await field(page,"Status").selectOption("Complete");
  await button(page,"Save").click();
  await expect(page.locator(".career-item")).toContainText("Complete");
  await button(page,"Record details").click();
  await field(page,"LOI status").selectOption("Received");
  await field(page,"Variable").fill("0");
  await button(page,"Save").click();
  await button(page,"Set joining date").click();
  await field(page,"Activity status").selectOption("Tentative");
  await field(page,"Date · IST").fill(day);
  await button(page,"Save").click();
  await button(page,"Back to Overview").click();
  await expect(page.getByText(/2 applications · 0 offers/)).toBeVisible();
  await expect(page.getByText(/No confirmed actions/)).toBeVisible();
  await button(page,"Offers").click();
  await expect(page.getByRole("table")).toContainText("INR 0");
  await expect(page.getByRole("table")).toContainText("Tentative");
  await button(page,"Applications").click();
  await field(page,"Search applications").fill("develop");
  await expect(page.locator(".career-row")).toHaveCount(1);
  await page.locator(".career-row").click();
  await button(page,"Archive application").click();
  await button(page,"Restore application").waitFor();
  await page.reload();
  await navigate(page, "Career");
  await expect(page.locator(".career-row")).toHaveText(/Analyst.*Selected/);
  await button(page,"Archived").click();
  await page.locator(".career-row").click();
  await button(page,"Restore application").click();
  await button(page,"Archive application").waitFor();
  await button(page,"Back to Archived").click();
  await button(page,"Pipeline").click();
  await expect(page.locator(".career-row")).toHaveCount(2);
});

test("preview: career task creation and existing task link update one agenda, keep plans, clear on cancellation", async ({ page }) => {
  await preview(page);
  await button(page,"Add task").click();
  await field(page,"Task").fill("Review notes");
  await button(page,"Save").click();
  await navigate(page, "Career");
  await create(page,"Engineer");
  await button(page,"Add activity").click();
  await field(page,"Activity status").selectOption("Confirmed");
  await field(page,"Date · IST").fill(day);
  await field(page,"Source reference").fill("First notice");
  await field(page,"Linked task").selectOption({ label: "Review notes" });
  await button(page,"Save").click();
  await button(page,"Edit activity: Registration deadline").click();
  await field(page,"Date · IST").fill("2027-01-06");
  await field(page,"Source reference").fill("Updated notice");
  await button(page,"Save").click();
  await page.getByText("Previous details (1)").click();
  await expect(page.getByText(/First notice/)).toBeVisible();
  await button(page,"Add activity").click();
  await field(page,"Activity status").selectOption("Confirmed");
  await field(page,"Date · IST").fill(day);
  await field(page,"Exact time · IST").fill("15:30");
  await field(page,"Linked task").selectOption("new");
  await field(page,"Task title").fill("Register");
  await button(page,"Save").click();
  await button(page,"Today").click();
  await expect(page.locator(".career-action")).toHaveCount(2);
  await navigate(page, "Upcoming");
  await expect(page.locator(`#agenda-${day} article`)).toHaveCount(1);
  await expect(page.locator(`#agenda-${day}`)).toContainText("15:30");
  await expect(page.locator("#agenda-2027-01-04")).toContainText("Review notes");
  await expect(page.locator("#agenda-2027-01-06 .deadline-link")).toHaveCount(1);
  await expect(page.locator(".agenda .career-action")).toHaveCount(0);
  await page.locator(`#agenda-${day} .entry`).click();
  await expect(field(page,"Deadline date")).toHaveAttribute("readonly", "");
  await button(page,"Cancel").click();
  await navigate(page, "Career");
  await page.locator(".career-row").click();
  await button(page,"Edit activity: Registration deadline").last().click();
  await field(page,"Activity status").selectOption("Cancelled");
  await button(page,"Save").click();
  await navigate(page, "Upcoming");
  await expect(page.locator(`#agenda-${day} article`)).toHaveCount(0);
  await button(page,"Inbox").click();
  await expect(page.locator(".entry")).toContainText("Register");
});

test("preview: competing application edits retain the losing draft and show the winner", async ({ page, context }) => {
  await preview(page);
  await navigate(page, "Career");
  await create(page,"Engineer");
  const other = await context.newPage();
  await preview(other);
  await navigate(other, "Career");
  await other.locator(".career-row").click();
  for (const p of [page,other]) await button(p,"Edit application").click();
  await field(page,"Role").fill("Winner");
  await button(page,"Save").click();
  await expect(page.getByRole("heading", { name: /Winner/ })).toBeVisible();
  await field(other,"Role").fill("Retained");
  await button(other,"Save").click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("Career changed");
  await expect(field(other,"Role")).toHaveValue("Retained");
  await other.keyboard.press("Escape");
  await button(other,"Discard").click();
  await expect(other.getByRole("heading", { name: /Winner/ })).toBeVisible();
});

function example(organization: string, role: string, stage: Application["stage"]): Application {
  return {
    id: id(), profile: { organization, role, opportunity: "Graduate program", channel: "Campus", location: "Pune",
      arrangement: "Hybrid", applied: "2026-12-22", source: "https://example.invalid/graduate" },
    archived: false, stage, version: 4, transitions: [{ stage: "Applied", at }, { stage, at }],
    activities: [{ id: id(), kind: "Technical interview", label: "Round 2", day, time: "14:30",
      source: "Placement office · notice 4", status: "Confirmed", task_id: null, history: [
        { at, kind: "Technical interview", label: "Round 2", day, time: null, source: "Notice 3", status: "Tentative" },
      ] }],
    offer: null, checks: [{ id: id(), name: "Academic records", status: "Pending", due: day, source: "Document list" }],
  };
}
async function mock(page: Page) {
  const api = { fail: false, expired: false, writes: [] as string[], data: { applications: [], tasks: [] } as CareerData };
  await page.clock.setFixedTime(new Date(at));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== cloud) return route.abort();
    const today = "2027-01-04";
    if (url.pathname === "/api/tasks") return route.fulfill({ json: { active: [], completed: [], next: null,
      daily: { day: today, focus: { ids: [], version: 0 }, finished: [] } } });
    if (url.pathname === "/api/habits") return route.fulfill({ json: { day: today, today, detail: null, habits: [],
      logs: [], corrections: [], streaks: null } });
    if (url.pathname === "/api/goals") return route.fulfill({ json: { today, goals: [], tasks: [], visions: [] } });
    if (url.pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    if (url.pathname !== "/api/career") return route.continue();
    expect(url.search).toBe("");
    expect(route.request().method()).toBe("POST");
    const { change } = route.request().postDataJSON();
    if (change) api.writes.push(JSON.stringify(change));
    if (api.expired) return route.fulfill({ status: 401 });
    if (api.fail || change) return route.fulfill({ status: 503 });
    return route.fulfill({ json: api.data });
  });
  return api;
}

test("cloud: failed read, bounded Today, stale data, identical retry and expired save clear private state", async ({ page }) => {
  const api = await mock(page);
  api.fail = true;
  await page.goto(cloud);
  await expect(page.getByText(/Couldn’t refresh career/)).toBeVisible();
  await expect(page.getByText(/No upcoming confirmed|Your day is clear/)).toHaveCount(0);
  api.fail = false;
  api.data.applications = [example("Synthetic","One","Selected"), example("Synthetic","Two","Applied")];
  await button(page,"Retry career").click();
  await expect(page.locator(".career-action")).toHaveCount(3);
  await navigate(page, "Upcoming");
  await expect(page.locator(`#agenda-${day} .career-action`)).toHaveCount(4);
  await page.locator(".career-action").first().click();
  await expect(button(page,"Edit application")).toBeVisible();
  api.fail = true;
  await navigate(page, "Refresh");
  await expect(page.getByText(/Last career sync/)).toBeVisible();
  await button(page,"Edit application").click();
  await field(page,"Role").fill("Private draft");
  await button(page,"Save").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("not confirmed");
  api.expired = true;
  await button(page,"Retry save").click();
  await expect(page.getByRole("heading", { name: "Sign in to LifeOS" })).toBeVisible();
  expect(api.writes).toHaveLength(2);
  expect(api.writes[0]).toEqual(api.writes[1]);
  await expect(page.locator(".workspace,dialog")).toHaveCount(0);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

for (const theme of ["dark","light"]) test(`career reflow, keyboard and recovery · ${theme}`, async ({ page }) => {
  test.setTimeout(120000);
  const directory = process.env.CAREER_SCREENSHOTS;
  const api = await mock(page);
  if (theme === "light") await page.context().addCookies([{ name: "lifeos-theme", value: theme, url: cloud }]);
  await page.goto(cloud);
  await button(page,"More").press("Enter");
  await button(page,"Career").press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
  async function inspect(name: string) {
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({ width, height: width >= 768 ? 960 : 844 });
      const issues = await page.locator("html,dialog,.editor-body,.career,.career-item,.module-nav,.goal-tabs,.career-row")
        .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth+1).map(n => n.className));
      expect(issues, `${name} ${width}`).toEqual([]);
      if (await page.locator("dialog").count()) await expect(page.locator("footer .solid")).toBeInViewport({ ratio: 1 });
      if (directory) await page.screenshot({ path: `${directory}/${theme}-${width}-${name}.png`, animations: "disabled",
        fullPage: width >= 768 && !(await page.locator("dialog").count()) });
    }
  }
  await expect(page.getByText(/Add your first application/)).toBeVisible();
  await inspect("empty");
  await button(page,"Add application").press("Enter");
  await expect(field(page,"Organization")).toBeFocused();
  await inspect("create");
  await field(page,"Organization").fill("Example Works");
  await button(page,"Save").click();
  await expect(button(page,"Retry save")).toBeVisible();
  await inspect("failed-save");
  await page.keyboard.press("Escape");
  await button(page,"Discard").click();
  const first = example("Example Works","Systems engineer","Interview");
  const second = example("Sample Labs","Graduate developer","Offer received");
  const third = example("Demo Studio","Software trainee","Offer received");
  second.offer = { status: "Received", written: "Received", loi: "Signed", location: "Pune", currency: "INR",
    ctc: "720000", fixed: "600000", variable: "120000", conditions: "Six months probation" };
  third.offer = { ...second.offer, location: "Mumbai", fixed: "640000", variable: "80000", bonus: "25000" };
  second.activities = [{ ...first.activities[0], id: id(), kind: "Acceptance deadline", label: null,
    day: "2027-01-10", time: null, history: [] }];
  third.activities = [];
  second.checks = [];
  third.checks = [];
  api.data.applications = [first,second,third];
  await button(page,"Refresh").click();
  await expect(page.locator(".career-row")).toHaveCount(3);
  await inspect("overview");
  await button(page,"Pipeline").click();
  await inspect("pipeline");
  await button(page,"Offers").click();
  await expect(page.getByRole("table")).toContainText("INR 7,20,000");
  await page.getByRole("region", { name: "Compare offers" }).focus();
  await inspect("offers");
  await button(page,"Onboarding").click();
  await inspect("checklist");
  await page.locator(".career-row").first().click();
  await page.getByText("Application details & stage history").click();
  await page.getByText("Previous details (1)").click();
  await inspect("details");
  await button(page,"Edit activity: Round 2").click();
  await inspect("activity");
  await page.keyboard.press("Escape");
  await expect(button(page,"Edit activity: Round 2")).toBeFocused();
  await button(page,"Back to Onboarding").click();
  api.fail = true;
  await button(page,"Refresh").click();
  await expect(page.getByText(/Last career sync/)).toBeVisible();
  await inspect("error");
});
