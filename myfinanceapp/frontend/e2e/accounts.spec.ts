import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a bank is added, renamed and deleted from its tab", async ({ page }) => {
  await signIn(page, "/accounts");
  await page.getByRole("button", { name: "Banks", exact: true }).click();

  await page.getByRole("button", { name: "Add bank" }).first().click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("E2E Bank");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  const row = page.getByRole("row", { name: /E2E Bank/ });
  await expect(row).toBeVisible();

  await row.getByTitle("Rename bank").click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("E2E Savings Bank");
  await dialog.getByRole("button", { name: "Save" }).click();
  const renamed = page.getByRole("row", { name: /E2E Savings Bank/ });
  await expect(renamed).toBeVisible();

  await renamed.getByTitle("Delete bank").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(renamed).toHaveCount(0);
});
