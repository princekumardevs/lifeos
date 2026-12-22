import { test, expect } from "@playwright/test";
test("local capture and reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Local preview/)).toBeVisible();
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Test planner");
  await page.getByRole("button", { name: "Save" }).click();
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
