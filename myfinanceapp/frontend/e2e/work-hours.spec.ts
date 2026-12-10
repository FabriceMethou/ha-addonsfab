import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a work profile gives an hourly rate and prices an amount in hours", async ({ page }) => {
  await signIn(page, "/work-hours");
  await page.getByRole("tab", { name: "Work profiles" }).click();
  await page.getByRole("button", { name: "Add profile" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Owner").click();
  await page.getByRole("option").first().click();
  await dialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: "Typed by hand" }).click();
  await dialog.getByLabel("Monthly salary (net)").fill("3200");
  await dialog.getByLabel("Working hours a month").fill("160");
  await dialog.getByRole("button", { name: "Add profile" }).click();
  await expect(dialog).toHaveCount(0);
  const row = page.getByRole("row", { name: /3,200|3 200|3200/ });
  await expect(row).toContainText("20");

  await page.getByRole("tab", { name: "Calculator" }).click();
  await page.getByLabel("Owner").click();
  await page.getByRole("option").first().click();
  await page.getByLabel("Amount").fill("100");
  await page.getByRole("button", { name: "Calculate" }).click();
  await expect(page.getByText("5.0h", { exact: true })).toBeVisible();
});
