import { expect, test } from "@playwright/test";
import { pick, signIn } from "./helpers";

// 2.44.1: the page crashed when the new-look dashboard had been opened first
// (it keeps the holdings list in another shape under the same cache name).
test("Phone payments opens after the new-look dashboard, and Modify adds the line", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  await page.request.put("/api/auth/appearance", { headers, data: { look: "new", theme: "light" } });
  await page.reload();
  await page.getByText("Dashboard", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "This month" })).toBeVisible();
  await page.getByText("Phone payments", { exact: true }).first().click();

  await expect(page.getByText("Expense of €12.00 at E2E Market")).toBeVisible();
  await expect(page.getByText("This page stopped working")).toHaveCount(0);
  // Filed as before from the shop's history; the account is still to choose.
  await expect(page.getByText(/Food ›/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toBeDisabled();

  await page.getByRole("button", { name: "Modify" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/From the phone/)).toBeVisible();
  await pick(dialog, "Account", "E2E Checking");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect(page.getByText("Expense of €12.00 at E2E Market")).toHaveCount(0);
  await page.request.put("/api/auth/appearance", { headers, data: { look: "classic", theme: "dark" } });
});
