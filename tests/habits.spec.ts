import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const origin = "http://127.0.0.1:3127";
test.beforeEach(async ({ context, request, page }) => {
  page.setDefaultTimeout(8000);
  for (const path of ["/api/tasks", "/api/habits"]) {
    const response = await request.post(path, { headers: { origin } });
    expect(response.status()).toBe(503);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date("2026-12-07T08:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await button(page, "Habits").click();
  await expect(button(page, "Add habit")).toBeEnabled();
});

async function day(page: Page, date: string) {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.setFixedTime(new Date(`${date}T07:00:00Z`));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Habit date")).toHaveValue(date);
  await expect(page.locator(".habits div[aria-live=polite]")).toBeEmpty();
}
async function create(page: Page, name: string, kind = "boolean", routine = "Morning") {
  await button(page,"Add habit").click();
  await expect(page.getByLabel("Habit name")).toBeFocused();
  await page.getByLabel("Habit name").fill(name);
  await page.getByLabel("Habit type").selectOption(kind);
  await page.getByRole("combobox", { name: "Routine" }).selectOption(routine);
  if (kind === "numeric" || kind === "duration") await page.getByLabel("Target").fill("10");
  if (kind === "numeric") await page.getByLabel("Unit", { exact: true }).fill("pages");
  await button(page,"Save").click();
  await expect(button(page,`History for ${name}`)).toBeVisible();
}
async function failOnce(page: Page) {
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === "lifeos-habits") {
        indexedDB.open = open;
        throw new Error("Synthetic storage failure");
      }
      return open(name, version);
    };
  });
}
async function inspect(page: Page, name: string) {
  const contrast = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const luminance = (token: string) => {
      const hex = style.getPropertyValue(token).trim().slice(1);
      const value = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
      return [.2126, .7152, .0722].reduce((sum, weight, i) => {
        const c = parseInt(value.slice(i * 2, i * 2 + 2), 16) / 255;
        return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      }, 0);
    };
    const ratio = (a: string, b: string) => {
      const x = luminance(a), y = luminance(b);
      return (Math.max(x,y) + .05) / (Math.min(x,y) + .05);
    };
    const surfaces = ["--bg", "--surface", "--sidebar", "--elevated"];
    return {
      text: Math.min(ratio("--selected-text","--selected"), ratio("--secondary","--selected"),
        ratio("--accent","--on-accent"), ...surfaces.flatMap(bg =>
          ["--text","--secondary","--accent","--success","--warning","--info","--danger"].map(fg => ratio(fg, bg)))),
      controls: Math.min(...surfaces.map(bg => ratio("--control", bg))),
    };
  });
  expect(contrast.text).toBeGreaterThanOrEqual(4.5);
  expect(contrast.controls).toBeGreaterThanOrEqual(3);
  await expect(page.locator(".habits button").first()).toHaveCSS("transition-duration","0s");
  for (const width of [360,390,768,1440]) {
    await page.setViewportSize({ width, height: width >= 768 ? 950 : 844 });
    if (name === "heatmap" || name === "correction-light")
      await page.evaluate(() => window.scrollTo(0,document.body.scrollHeight));
    else if (!await page.locator("dialog").count()) await page.evaluate(() => window.scrollTo(0,0));
    const problems = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("html,dialog,.editor-body,.heatmap,.habit-row,nav,.toolbar,.habits button,nav button"));
      return nodes.filter(node => node.scrollWidth > node.clientWidth + 1 ||
        (innerWidth < 768 && node.matches("button") && node.clientWidth &&
          (node.getBoundingClientRect().width < 47.9 || node.getBoundingClientRect().height < 48)))
        .map(node => node.className || node.textContent?.slice(0,20));
    });
    expect(problems, `${name} at ${width}px`).toEqual([]);
    const directory = process.env.LIFEOS_SCREENSHOTS;
    if (directory) await page.screenshot({ path: `${directory}/${width}-habit-${name}.png`, animations: "disabled" });
  }
}

test("competing daily edits refresh the winner and preserve the conflicting draft", async ({ page, context }) => {
  await create(page,"Walk","duration");
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date("2026-12-07T08:00:00Z"));
  await other.goto("/");
  await button(other,"Log Walk").click();
  await other.getByLabel("Achieved").fill("4");
  await button(page,"Log Walk").click();
  await page.getByLabel("Achieved").fill("11");
  await button(page,"Save").click();
  await expect(button(page,"History for Walk")).toContainText("11 / 10");
  await button(other,"Save").click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("Habit changed");
  await expect(other.getByLabel("Achieved")).toHaveValue("4");
  await button(other,"Cancel").click();
  await button(other,"Discard").click();
  await expect(button(other,"History for Walk")).toContainText("11 / 10");
});

test("habit editor, keyboard, failed save retry, one tap, undo, stale and empty states",async ({page})=>{
  test.setTimeout(60000);
  await expect(page.getByText(/No habits yet/)).toBeVisible();
  await inspect(page,"empty");
  await button(page,"Add habit").click();
  await page.keyboard.press("Escape");
  await expect(button(page,"Add habit")).toBeFocused();
  await button(page,"Add habit").click();
  await page.getByLabel("Habit name").fill("Open the curtains");
  await inspect(page,"create");
  await page.keyboard.press("Escape");
  await expect(button(page,"Keep editing")).toBeFocused();
  await button(page,"Keep editing").click();
  await failOnce(page);
  await button(page,"Save").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("not confirmed");
  await expect(page.getByLabel("Habit name")).toHaveValue("Open the curtains");
  await inspect(page,"failed-save");
  await button(page,"Save").click();
  await button(page,"Today").click();
  await button(page,"Complete Open the curtains").click();
  await expect(page.getByText("1 of 1 eligible completed")).toBeVisible();
  await button(page,"Undo Open the curtains").click();
  await expect(button(page,"Complete Open the curtains")).toBeEnabled();
  await failOnce(page);
  await button(page,"Refresh").click();
  await expect(page.locator(".habits [role=alert]")).toContainText("May be out of date");
  await inspect(page,"stale");
  await button(page,"Retry habits").click();
  await expect(page.locator(".habits [role=alert]")).toHaveCount(0);
});

test("routines, numeric and duration progress, Today, effective changes, heatmap, corrections and retirement",async ({page})=>{
  test.setTimeout(90000);
  await create(page,"Read a book","numeric");
  await create(page,"Stretch","duration","Afternoon");
  await create(page,"Avoid late coffee","avoidance","Evening");
  await button(page,"Failed Avoid late coffee").click();
  await expect(button(page,"History for Avoid late coffee")).toContainText("Unsuccessful");
  await expect(button(page,"Failed Avoid late coffee")).toHaveAttribute("aria-pressed","true");
  await button(page,"Kept Avoid late coffee").click();
  await expect(button(page,"Undo Avoid late coffee")).toHaveAttribute("aria-pressed","true");
  await expect(button(page,"Failed Avoid late coffee")).toHaveAttribute("aria-pressed","false");
  await button(page,"Log Stretch").click();
  await page.getByLabel("Achieved").fill("5");
  await button(page,"Save").click();
  await button(page,"Log Read a book").click();
  await page.getByLabel("Achieved").fill("12");
  await inspect(page,"numeric");
  await button(page,"Save").click();
  await expect(page.getByLabel("Read a book progress")).toHaveAttribute("value","10");
  await expect(button(page,"History for Read a book")).toContainText("12 / 10");
  await button(page,"History for Read a book").click();
  await button(page,"Edit habit").click();
  await page.getByLabel("Target").fill("20");
  await button(page,"Sun").click();
  await inspect(page,"edit");
  await button(page,"Save").click();
  await expect(page.getByText(/From 8 Dec 2026:/)).toContainText("20 pages");
  await button(page,"All habits").click();
  await inspect(page,"routines");
  await button(page,"Today").click();
  await button(page,"Add task").click();
  await page.getByLabel("Task", { exact: true }).fill("Review the draft");
  await button(page,"Save").click();
  await expect(page.getByText("2 of 3 eligible completed")).toBeVisible();
  await inspect(page,"today");
  await button(page,"Habits").click();
  await day(page,"2026-12-08");
  await button(page,"Log Read a book").click();
  await page.getByLabel("Achieved").fill("8");
  await button(page,"Save").click();
  await day(page,"2026-12-09");
  await button(page,"Log Read a book").click();
  await button(page,"Excuse skip").click();
  await day(page,"2026-12-10");
  await button(page,"Log Read a book").click();
  await button(page,"Unsuccessful").click();
  await expect(page.getByRole("group", { name: "Read a book weekly history" }).locator("[data-result]"))
    .toHaveText(["✓", "◐", "↷", "×", "·", "·", "–"]);
  await expect(page.getByRole("img", { name: /Read a book, 8 Dec 2026: Partial/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Read a book, 10 Dec 2026: Unsuccessful/ })).toHaveAttribute("aria-current", "date");
  await day(page,"2026-12-17");
  await button(page,"History for Read a book").click();
  await expect(page.getByRole("button",{ name:/13 Dec 2026: Rest/ })).toBeVisible();
  await expect(page.getByRole("button",{ name:/8 Dec 2026: Partial/ })).toBeVisible();
  await inspect(page,"details");
  await inspect(page,"heatmap");
  await page.getByRole("button",{ name:/^7 Dec 2026: Completed/ }).click();
  await expect(page.getByRole("heading",{name:"7 Dec 2026 · IST"})).toBeFocused();
  await button(page,"Correct log").click();
  await page.getByLabel("Achieved").fill("7");
  await button(page,"Save").click();
  await expect(page.getByText(/Previously: Completed/)).toContainText("12 / 10 pages");
  await expect(page.getByText("Partial · 7 / 10 pages")).toBeVisible();
  await page.getByRole("button",{name:/switch to light mode/i}).click();
  await inspect(page,"correction-light");
  await button(page,"Jump to today").click();
  await button(page,"Retire habit").click();
  await page.getByRole("dialog").getByRole("button",{name:"Retire habit"}).click();
  await expect(page.getByText(/Retirement 18 Dec 2026/)).toBeVisible();
  await button(page,"All habits").click();
  await day(page,"2026-12-18");
  await expect(page.getByRole("heading",{name:"Retired"})).toBeVisible();
  await expect(button(page,"Log Read a book")).toHaveCount(0);
  await button(page,"History for Read a book").click();
  await expect(page.getByRole("button",{ name:/^7 Dec 2026: Partial/ })).toBeVisible();
});
