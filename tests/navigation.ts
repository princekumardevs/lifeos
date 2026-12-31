import type { Page } from "@playwright/test";

export async function openMoreForMeasurement(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).press("Enter");
  // A fractional translate during the entrance animation can distort bounding boxes.
  await page.getByRole("dialog", { name: "More" }).evaluate(async dialog => {
    await Promise.all(dialog.getAnimations().map(animation => animation.finished));
  });
}

export async function navigate(page: Page, name: "Career" | "Health" | "Goals" | "Journal" | "Inbox" | "Upcoming" | "Refresh") {
  const button = (label: string) => page.getByRole("button", { name: label, exact: true });
  if (page.viewportSize()!.width < 768) await button("More").click();
  await button(name).click();
}

export async function switchTheme(page: Page) {
  const mobile = page.viewportSize()!.width < 768;
  if (mobile) await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
  if (mobile) await page.keyboard.press("Escape");
}
