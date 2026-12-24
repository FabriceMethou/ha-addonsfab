import { expect, test } from "@playwright/test";
import { selectOf, signIn } from "./helpers";

test("a budget is added, changed and deleted", async ({ page }) => {
  await signIn(page, "/budgets");
  await page.getByRole("button", { name: "Add budget" }).first().click();
  let dialog = page.getByRole("dialog");
  await selectOf(dialog, "Category").click();
  await page.getByRole("option").first().click();
  await dialog.locator('input[type="number"]').fill("321");
  await dialog.getByRole("button", { name: "Add budget" }).click();
  const row = page.getByRole("row", { name: /321/ });
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Edit budget" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.locator('input[type="number"]')).toHaveValue("321");
  await dialog.locator('input[type="number"]').fill("456");
  await dialog.getByRole("button", { name: "Update budget" }).click();
  const changed = page.getByRole("row", { name: /456/ });
  await expect(changed).toBeVisible();

  // The dashboard follows without loading the page again (2.80.0).
  const go = (to: string) => page.getByText(to, { exact: true }).first().click();
  await go("Dashboard");
  await expect(page.getByRole("heading", { name: "Left in this month's budgets" })).toBeVisible();
  await go("Budgets & Savings goals");
  await changed.getByRole("button", { name: "Delete budget" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(changed).toHaveCount(0);
  await go("Dashboard");
  await expect(page.getByRole("heading", { name: /^Spent so far in / })).toBeVisible();
});
