import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a recipient is added, renamed after the preview, and deleted", async ({ page }) => {
  await signIn(page, "/recipients");
  await page.getByRole("button", { name: "Add recipient" }).first().click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("E2E Bakery");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("row", { name: /E2E Bakery/ })).toBeVisible();

  await page.getByRole("button", { name: "Rename E2E Bakery" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("E2E Corner Bakery");
  await dialog.getByRole("button", { name: "Review change" }).click();
  await expect(dialog.getByText("Confirm before this goes ahead")).toBeVisible();
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("row", { name: /E2E Corner Bakery/ })).toBeVisible();

  await page.getByRole("button", { name: "Delete E2E Corner Bakery" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("row", { name: /E2E Corner Bakery/ })).toHaveCount(0);
});
