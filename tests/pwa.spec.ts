import { expect, test, type Page } from "@playwright/test";
import { defaultReminderSettings, type ReminderSnapshot } from "../lib/reminders";
import { navigate, openMoreForMeasurement, switchTheme } from "./navigation";

const origin = "http://127.0.0.1:3128";
const directory = process.env.LIFEOS_SCREENSHOTS;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function capture(page: Page, name: string) {
  if (directory) await page.screenshot({ path: `${directory}/pwa-${name}.png`, animations: "disabled" });
}

async function cloud(page: Page) {
  const api = { reads: 0, habits: 0, goals: 0, writes: 0, expired: false };
  const id = crypto.randomUUID();
  await page.route("**/api/*", route => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host !== origin) return route.abort();
    if (api.expired) return route.fulfill({ status: 401 });
    if (pathname === "/api/fittrack") return route.fulfill({ status: 503 });
    const body = route.request().postDataJSON();
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    if (pathname === "/api/habits") {
      api.habits++;
      return route.fulfill({ json: { day: today, today, detail: null, habits: [], logs: [], corrections: [], streaks: null } });
    }
    if (pathname === "/api/goals") {
      api.goals++;
      return route.fulfill({ json: { today, goals: [], visions: [], tasks: [] } });
    }
    if (pathname === "/api/journal") return route.fulfill({ json: { view: "list", rows: [] } });
    if (pathname === "/api/career") return route.fulfill({ json: { applications: [], tasks: [] } });
    if (body.item) {
      api.writes++;
      return route.abort("internetdisconnected");
    }
    api.reads++;
    const { day } = body.query;
    return route.fulfill({ json: {
      active: [{ id, title: "Review project notes", planned: day, time: null, cutoff: null, deadline: null, done: false, version: 1 }],
      completed: [], next: null, daily: { day, focus: { ids: [], version: 0 }, finished: [] },
    } });
  });
  await page.goto(origin);
  await expect(page.getByText("Review project notes")).toBeVisible();
  await expect(page.getByText(/No habits yet/)).toBeVisible();
  return api;
}

async function controlled(page: Page) {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(origin + "/");
}

test("manifest, launch identity, icon dimensions and worker headers", async ({ page, request }) => {
  const response = await page.goto(origin);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await request.get(new URL(href!, origin).href);
  expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
  const data = await manifest.json();
  expect(data).toMatchObject({
    name: "LifeOS", short_name: "LifeOS", id: "/", start_url: "/", scope: "/", display: "standalone",
    orientation: "any", background_color: "#11131d", theme_color: "#11131d",
  });
  expect(data.icons.map(({ sizes, purpose }: { sizes: string; purpose: string }) => [sizes, purpose]))
    .toEqual([["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"]]);
  for (const { src, sizes } of [...data.icons,
    { src: await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"), sizes: "180x180" },
    { src: await page.locator('link[rel="icon"]').getAttribute("href"), sizes: "32x32" },
  ]) {
    const url = new URL(src, origin);
    expect(url.origin).toBe(origin);
    const image = await request.get(url.href);
    expect(image.headers()["content-type"]).toContain("image/png");
    const bytes = await image.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(sizes);
  }
  const worker = await request.get(origin + "/sw.js");
  expect(worker.headers()["cache-control"]).toContain("no-store");
  expect(worker.headers()["content-type"]).toContain("javascript");
  expect(await worker.text()).toBe(await (await request.get(origin + "/sw.js")).text());
  await controlled(page);
});

test("controlled navigation uses a generic offline screen, no private caches, then rechecks access", async ({ page, context }) => {
  const api = await cloud(page);
  await controlled(page);
  await page.evaluate(async () => {
    await caches.open("unrelated");
    await fetch("/auth/callback", { redirect: "manual", credentials: "include" });
  });
  await navigate(page, "Journal");
  await button(page, "Add journal entry").click();
  await page.getByLabel("Entry", { exact: true }).fill("Synthetic private entry");
  await context.setOffline(true);
  const response = await page.reload();
  await expect(page.getByRole("heading", { name: "Can’t reach LifeOS" })).toBeVisible();
  expect(response?.fromServiceWorker()).toBe(true);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  expect(await page.content()).not.toMatch(/Review project notes|Synthetic private entry|workspace"/);
  await capture(page, "offline");
  api.expired = true;
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByText("Sign in to LifeOS")).toBeVisible();
  expect(await page.evaluate(() => caches.keys())).toEqual(["unrelated"]);
  expect(await page.evaluate(async () => (await (await caches.open("unrelated")).keys()).length)).toBe(0);
});

test("failed save stays in memory; reconnection reads without replay and expiry removes the draft", async ({ page, context }) => {
  const api = await cloud(page);
  await controlled(page);
  await context.setOffline(true);
  await expect(page.getByText(/Offline\. Data may be out of date/)).toBeVisible();
  await button(page, "Add task").click();
  const input = page.getByLabel("Task", { exact: true });
  await input.fill("Private draft");
  await expect(page.getByRole("dialog")).toContainText("Offline. Reconnect before saving.");
  await button(page, "Save").click();
  await expect(page.getByText(/Save not confirmed/)).toBeVisible();
  await capture(page, "failed-save");
  const before = { ...api };
  await context.setOffline(false);
  for (const key of ["reads", "habits", "goals"] as const) await expect.poll(() => api[key]).toBeGreaterThan(before[key]);
  await expect(input).toHaveValue("Private draft");
  await expect(button(page, "Retry save")).toBeEnabled();
  expect(api.writes).toBe(1);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  api.expired = true;
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page.getByText("Sign in to LifeOS")).toBeVisible();
  await expect(page.locator(".workspace,dialog")).toHaveCount(0);
  expect(api.writes).toBe(1);
});

test("unconfirmed logout warns; confirmed local sign-out clears both tabs including a draft", async ({ page, context }) => {
  const other = await context.newPage();
  await cloud(page);
  await cloud(other);
  await button(other, "Add task").click();
  await other.getByLabel("Task", { exact: true }).fill("Private draft");
  await page.route("**/auth", route => route.abort(), { times: 1 });
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await expect(page.getByText(/Sign-out could not be confirmed/)).toBeVisible();
  await expect(other.getByRole("dialog")).toBeVisible();
  await button(page, "More").click();
  const confirmation = page.waitForResponse(origin + "/auth");
  await button(page, "Sign out").click();
  expect((await confirmation).status()).toBe(204);
  expect((await confirmation).headers()["cache-control"]).toContain("no-store");
  for (const tab of [page, other]) {
    await expect(tab.getByText("Sign in to LifeOS")).toBeVisible();
    await expect(tab.locator(".workspace,dialog")).toHaveCount(0);
    expect(await tab.evaluate(() => caches.keys())).toEqual([]);
  }
});

test("waiting worker reloads only the requesting tab; other editor survives until explicit discard", async ({ page, context }) => {
  // A different initial script URL creates a real waiting worker on the same scope.
  await context.addInitScript(() => {
    if (sessionStorage.getItem("initial")) return;
    sessionStorage.setItem("initial", "yes");
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = (_, options) => {
      navigator.serviceWorker.register = register;
      return register("/sw.js?initial", options);
    };
  });
  await cloud(page);
  await controlled(page);
  const other = await context.newPage();
  await cloud(other);
  await controlled(other);
  await button(other, "Add task").click();
  await other.getByLabel("Task", { exact: true }).fill("Unfinished work");
  // Count actual document loads. Next also updates history in the same document.
  await page.addInitScript(() => {
    if (window === top) sessionStorage.setItem("loads", String(Number(sessionStorage.getItem("loads")) + 1));
  });
  await page.evaluate(async () => {
    await caches.open("unrelated");
    await navigator.serviceWorker.register("/sw.js");
  });
  const action = button(page, "Update and reload");
  await expect(action).toBeEnabled();
  await capture(page, "update");
  let release!: () => void;
  const saving = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/tasks", async route => {
    if (route.request().postDataJSON().item) await saving;
    await route.fallback();
  });
  await button(page, "Toggle Review project notes").click();
  await expect(action).toBeDisabled();
  release();
  await expect(page.getByText(/Save not confirmed/)).toBeVisible();
  await expect(action).toBeDisabled();
  await button(page, "Dismiss").click();
  await page.evaluate(async () => {
    const waiting = (await navigator.serviceWorker.ready).waiting!;
    waiting.postMessage = () => {
      delete (waiting as Partial<ServiceWorker>).postMessage;
      throw new Error("synthetic activation failure");
    };
  });
  await action.click();
  await button(page, "Retry update").click();
  await expect(action).toBeEnabled();
  await Promise.all([page.waitForEvent("load"), action.click()]);
  await expect(page.getByText("Review project notes")).toBeVisible();
  await expect(action).toHaveCount(0);
  await expect(other.getByLabel("Task", { exact: true })).toHaveValue("Unfinished work");
  await other.keyboard.press("Escape");
  await button(other, "Discard").click();
  const reload = button(other, "Update and reload");
  await expect(reload).toBeEnabled();
  await Promise.all([other.waitForEvent("load"), reload.click()]);
  await expect(other.getByText("Review project notes")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("loads"))).toBe("1");
  expect(await page.evaluate(() => caches.keys())).toEqual(["unrelated"]);
});

test("failed registration offers retry and install needs an explicit gesture", async ({ page }) => {
  await page.addInitScript(() => {
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = () => {
      navigator.serviceWorker.register = register;
      return Promise.reject(new Error("synthetic registration failure"));
    };
  });
  await cloud(page);
  await button(page, "Retry update").click();
  await controlled(page);
  await button(page, "More").click();
  await page.evaluate(() => {
    const offer = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => {
        document.title = "Prompt invoked";
        return { outcome: "dismissed" };
      },
    });
    window.dispatchEvent(offer);
  });
  await expect(page).not.toHaveTitle("Prompt invoked");
  await button(page, "Install LifeOS").press("Enter");
  await expect(page).toHaveTitle("Prompt invoked");
  await button(page, "How to install").click();
  await expect(page.getByRole("dialog", { name: "More" }).getByText(/In Chrome, use the install icon/)).toBeVisible();
  await capture(page, "install");
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(button(page, "How to install")).toHaveCount(0);
});

test("standalone simulation hides installation and preserves keyboard, themes and navigation at five widths", async ({ page }) => {
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = query => match(query.includes("display-mode: standalone") ? "all" : query);
  });
  await cloud(page);
  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width >= 768 ? 950 : 844 });
    const account = button(page, width < 768 ? "More" : "Owner account");
    await account.press("Enter");
    await expect(button(page, "Sign out")).toBeVisible();
    await expect(page.locator("#owner-menu button")).toHaveCount(2);
    if (width < 768) await expect(page.locator(".system-actions button")).toHaveCount(4);
    await page.keyboard.press("Escape");
    await expect(account).toBeFocused();
    for (const theme of ["dark", "light"]) {
      expect(await page.locator("html").evaluate(el => el.scrollWidth)).toBe(width);
      async function checkTargets(selector: string, count: number) {
        const controls = page.locator(selector);
        await expect(controls).toHaveCount(count);
        for (const control of await controls.all()) {
          await expect(control).toBeVisible();
          const box = (await control.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(width < 768 ? 48 : 40);
        }
      }
      if (width < 768) {
        await checkTargets(".dock button", 5);
        await openMoreForMeasurement(page);
        await checkTargets(".module-nav button,.system-actions button", 10);
        await page.keyboard.press("Escape");
      } else await checkTargets(".sidebar button,.sync button,.account > button,.desktop-capture", 12);
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", theme === "dark" ? "#11131d" : "#f7f6fb");
      await capture(page, `${width}-${theme}`);
      await switchTheme(page);
    }
  }
});

test("development preview stays independent and never registers a worker", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".workspace")).toBeVisible();
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name))).toContain("lifeos-local-v1");
  await expect(page.getByText(/Install LifeOS|How to install/)).toHaveCount(0);
});

async function reminderPage(page: Page, permission: "default" | "denied" | "unsupported" = "default") {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const key = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
  const now = "2027-01-03T02:00:00Z";
  const snapshot: ReminderSnapshot = {
    settings: structuredClone(defaultReminderSettings), vapidPublicKey: key,
    devices: [{ id: crypto.randomUUID(), name: "Android Chrome", state: "active", createdAt: now, lastUsedAt: now }],
    history: [{ category: "morning_review", localDay: "2027-01-03", dueAt: now, state: "accepted",
      attemptCount: 1, reason: null, deviceName: "Android Chrome", updatedAt: now, nextAttemptAt: null }],
    health: { healthy: true, lastSuccessAt: now, lastAttemptAt: now },
  };
  await page.addInitScript(({ permission, key }) => {
    if (permission === "unsupported") { Reflect.deleteProperty(window, "Notification"); return; }
    let allowed: NotificationPermission = permission;
    Object.defineProperty(Notification, "permission", { get: () => allowed });
    Notification.requestPermission = async () => {
      sessionStorage.prompts = String(Number(sessionStorage.prompts || 0) + 1);
      return allowed = "granted";
    };
    let active = false;
    const subscription = {
      options: {}, unsubscribe: async () => { active = false; sessionStorage.removed = "yes"; return true; },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/synthetic",
        keys: { p256dh: key, auth: "A".repeat(22) } }),
    };
    Object.defineProperties(PushManager.prototype, {
      getSubscription: { value: async () => active ? subscription : null },
      subscribe: { value: async () => { active = true; return subscription; } },
    });
  }, { permission, key });
  await cloud(page);
  await controlled(page);
  const changes = { registrations: 0, tests: 0, fail: 0 };
  await page.route("**/api/reminders", route => {
    if (changes.fail) return route.fulfill({ status: changes.fail });
    const body = route.request().postDataJSON();
    if (body.settings) snapshot.settings = { ...body.settings.item, version: snapshot.settings.version + 1 };
    if (body.device) {
      changes.registrations++;
      const { id, name } = body.device.item;
      snapshot.devices = snapshot.devices.filter(d => d.id !== id);
      snapshot.devices.push({ id, name, state: "active", createdAt: now, lastUsedAt: null });
    }
    if (body.removeDevice) snapshot.devices = snapshot.devices.filter(d => d.id !== body.removeDevice.id);
    if (body.testDevice) changes.tests++;
    return route.fulfill({ json: snapshot });
  });
  await button(page, "More").press("Enter");
  await button(page, "Reminders").press("Enter");
  await expect(page.getByRole("switch", { name: "Enable reminders" })).toBeEnabled();
  return { snapshot, changes };
}

test("reminder preferences, conflict recovery, permission gesture, two devices and themes", async ({ page }) => {
  const { snapshot, changes } = await reminderPage(page);
  const master = page.getByRole("switch", { name: "Enable reminders" });
  await expect(master).not.toBeChecked();
  await master.press("Space");
  await page.getByRole("switch", { name: "Quiet hours" }).click();
  await page.getByLabel("To", { exact: true }).fill("22:00");
  await expect(button(page, "Save settings")).toBeDisabled();
  await page.getByLabel("To", { exact: true }).fill("06:00");
  await page.getByLabel("Deadline lead in minutes").fill("45");
  changes.fail = 409;
  await button(page, "Save settings").click();
  await expect(page.getByText(/Settings changed elsewhere/)).toBeVisible();
  await expect(master).toBeChecked();
  changes.fail = 0;
  await button(page, "Save settings").click();
  await expect(page.getByText("Reminder settings saved.")).toBeVisible();
  expect(snapshot.settings.taskDeadline.leadMinutes).toBe(45);
  expect(await page.evaluate(() => sessionStorage.prompts)).toBeUndefined();
  await button(page, "Register this device").click();
  await expect(page.getByText("This browser is registered.")).toBeVisible();
  await button(page, "Reconnect device").click();
  await expect(button(page, "Send test")).toHaveCount(2);
  await button(page, "Send test").last().click();
  await expect(page.getByText(/Test queued/)).toBeVisible();
  expect(changes).toMatchObject({ tests: 1, registrations: 2 });
  expect(await page.evaluate(() => sessionStorage.prompts)).toBe("1");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("googleapis");
  await expect(page.getByText("Provider accepted", { exact: true })).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    for (const theme of ["dark", "light"]) {
      await page.evaluate(() => scrollTo(0, 0));
      expect(await page.locator("html").evaluate(el => el.scrollWidth)).toBe(width);
      if (directory) {
        await page.screenshot({ path: `${directory}/reminders-${width}-${theme}.png`, fullPage: width >= 768, animations: "disabled" });
        if (width < 768) {
          await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
          await page.screenshot({ path: `${directory}/devices-${width}-${theme}.png`, animations: "disabled" });
        }
      }
      await switchTheme(page);
    }
  }
  await button(page, "Remove").first().click();
  await expect(button(page, "Remove")).toHaveCount(1);
  expect(await page.evaluate(() => sessionStorage.removed)).toBeUndefined();
  await button(page, "Remove").click();
  await expect(page.getByText(/No registered devices/)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.removed)).toBe("yes");
});

for (const state of ["denied", "unsupported"] as const) {
  test(`reminders show ${state} permission without prompting and clear on access loss`, async ({ page }) => {
    const { changes } = await reminderPage(page, state);
    await expect(page.getByText(`Permission: ${state}`)).toBeVisible();
    await expect(button(page, "Register this device")).toBeDisabled();
    expect(await page.evaluate(() => sessionStorage.prompts)).toBeUndefined();
    changes.fail = 401;
    await button(page, "Refresh reminders").click();
    await expect(page.getByText("Sign in to LifeOS")).toBeVisible();
    await expect(page.locator(".reminders")).toHaveCount(0);
  });
}

test("only confirmed logout unsubscribes the current reminder device", async ({ page }) => {
  const { snapshot } = await reminderPage(page);
  await button(page, "Register this device").click();
  await expect(page.getByText("This browser is registered.")).toBeVisible();
  const ids: (string | null)[] = [];
  await page.route("**/auth", route => {
    ids.push(new URLSearchParams(route.request().postData()!).get("device"));
    return route.fulfill({ status: ids.length === 1 ? 503 : 204 });
  });
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await expect(page.getByText(/Sign-out could not be confirmed/)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.removed)).toBeUndefined();
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await expect(page.getByText("Sign in to LifeOS")).toBeVisible();
  expect(ids).toEqual([snapshot.devices[1].id, snapshot.devices[1].id]);
  await expect.poll(() => page.evaluate(() => sessionStorage.removed)).toBe("yes");
  expect(await page.evaluate(() => localStorage.getItem("lifeos-push-device"))).toBeNull();
});

test("reminder origin check precedes authorization and disallows caching", async ({ request }) => {
  const response = await request.post(origin + "/api/reminders", { headers: { Origin: "https://other.invalid" }, data: {} });
  expect(response.status()).toBe(403);
  expect(response.headers()["x-lifeos-error"]).toBe("origin");
  expect(response.headers()["cache-control"]).toContain("no-store");
});
