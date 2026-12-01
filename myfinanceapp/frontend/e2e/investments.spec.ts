import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the page manages holdings: its figures and charts are in Reports", async ({ page }) => {
  await signIn(page, "/investments");

  await expect(page.getByRole("heading", { name: "Holdings & securities" })).toBeVisible();
  for (const title of ["Total return", "Income, 12 months", "Net invested", "Allocation"]) {
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  }
});

test("a sold-out holding is hidden until asked for", async ({ page }) => {
  await signIn(page, "/investments");

  await expect(page.getByText("Sold Out Fund")).toHaveCount(0);
  await page.getByText(/Show closed holdings \(1\)/).click();
  await expect(page.getByText("Sold Out Fund").first()).toBeVisible();
});

test("trades are not here: an old link to them lands on the holdings", async ({ page }) => {
  await signIn(page, "/investments?tab=trades");

  await expect(page.getByRole("tab", { name: "Trades" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Holdings" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Record trade" })).toHaveCount(0);
});

test("the owner filter narrows the page", async ({ page }) => {
  await signIn(page, "/investments");
  await expect(page.getByText("E2E Fund").first()).toBeVisible();

  await page.getByRole("combobox", { name: "Owner" }).click();
  await page.getByRole("option", { name: "Wife" }).click();

  await expect(page.getByText("E2E Fund")).toHaveCount(0);
});

test("the page fits the screen at laptop width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, "/investments");
  await expect(page.getByRole("heading", { name: "Holdings & securities" })).toBeVisible();

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(1280);
  await expect(page).toHaveURL(/\/investments/);
});
