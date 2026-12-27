import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:3128";

test("configured root slash accepts same-origin posts and rejects foreign origins", async ({ request }) => {
  for (const path of ["/auth", "/api/tasks"]) {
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
});

test("loss of session during save removes the private workspace and draft", async ({ page }) => {
  let denied = 0;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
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
