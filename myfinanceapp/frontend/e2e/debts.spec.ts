import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a debt asks for its account, then is added from its own window", async ({ page }) => {
  await signIn(page, "/debts");
  // Paid from: the account by its name (2.77.1).
  await expect(page.getByRole("button", { name: "E2E Checking" })).toBeVisible();
  await page.getByRole("button", { name: "Add debt" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Car loan, mortgage, credit card").fill("E2E car loan");
  await dialog.locator('input[name="original_amount"]').fill("6000");
  await dialog.locator('input[name="minimum_payment"]').fill("250");
  await dialog.getByRole("button", { name: "Add debt" }).click();
  await expect(dialog.getByText("Choose the account the payments leave from")).toBeVisible();

  await dialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option").first().click();
  await dialog.getByRole("button", { name: "Add debt" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("E2E car loan").first()).toBeVisible();
});
