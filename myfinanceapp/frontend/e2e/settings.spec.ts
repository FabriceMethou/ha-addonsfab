import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a currency is added from the Settings card", async ({ page }) => {
  await signIn(page, "/settings");
  await page.getByRole("button", { name: "Add currency" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Code").fill("CHF");
  await dialog.getByLabel("Name").fill("Swiss franc");
  await dialog.getByLabel("Rate to EUR").fill("1.05");
  await dialog.getByRole("button", { name: "Add currency" }).click();
  await expect(dialog).toHaveCount(0);
  const row = page.getByRole("row", { name: /CHF/ });
  await expect(row).toContainText("Swiss franc");
});
