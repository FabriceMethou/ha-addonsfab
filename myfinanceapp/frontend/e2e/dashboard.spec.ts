import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// 2.51.0: everything the classic dashboard showed is on the new one too.
test("the dashboard has the classic dashboard's blocks", async ({ page }) => {
  await signIn(page, "/transactions");
  await page.getByText("Dashboard", { exact: true }).first().click();
  // The test purchase is 10 days old: early in a month it sits in the one before.
  if (new Date().getDate() <= 10) await page.getByRole("button", { name: "Previous month" }).click();

  await expect(page.getByRole("heading", { name: /^Who spent what in / })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "See accounts →" })).toHaveAttribute("href", "/accounts");
  await expect(page.getByRole("heading", { name: "Where the money came from" })).toBeVisible();
  // Where the savings went, under Saved.
  await expect(page.getByRole("button", { name: /^Saved:/ })).toContainText(/in cash|Invested|investments/);
  // Each one can be hidden like the others.
  await page.getByRole("button", { name: "Edit dashboard" }).click();
  for (const label of ["Who spent what", "Accounts", "Where the money came from", "In and out, last 6 months",
                       "Budgets", "Spending forecast", "Savings goals"]) {
    await expect(page.getByRole("button", { name: `Hide ${label}`, exact: true })).toBeVisible();
  }
});
