import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the Investments tab shows the period's figures and holdings", async ({ page }) => {
  await signIn(page, "/reports");
  await page.getByRole("tab", { name: "Investments" }).click();

  await expect(page.getByText("Value at period end")).toBeVisible();
  await expect(page.getByText("€120.00").first()).toBeVisible();
  await expect(page.getByRole("cell", { name: /E2E Fund/ })).toBeVisible();

  // Both lines are really drawn, not just the axes around them.
  const lines = page.locator(".recharts-line-curve");
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toHaveAttribute("d", /^M.+[LC]/);
});

test("Money Flow shows where the savings went", async ({ page }) => {
  await signIn(page, "/reports");
  await page.getByRole("tab", { name: "Money Flow" }).click();

  await expect(page.getByText("Loan capital repaid").first()).toBeVisible();
  await expect(page.getByText("Kept in cash").first()).toBeVisible();
});

test("the daily price refresh can be turned off in Settings", async ({ page }) => {
  await signIn(page, "/settings");

  await expect(page.getByText("Refresh investment prices every day")).toBeVisible();
  await expect(page.getByText(/sends the symbols of your holdings to Yahoo/)).toBeVisible();
});

test("Reports opens on the Review, and every other tab is still there", async ({ page }) => {
  await signIn(page, "/reports");
  await expect(page.getByRole("tab", { name: "Review" })).toHaveAttribute("aria-selected", "true");

  // The year of serve.py's shop, 10 days ago, whatever today is.
  const shopDay = new Date(Date.now() - 10 * 86_400_000);
  await page.getByRole("button", { name: "A whole year" }).click();
  await page.getByRole("combobox", { name: "Year" }).click();
  await page.getByRole("option", { name: String(shopDay.getFullYear()), exact: true }).click();

  await expect(page.getByText("What changed most")).toBeVisible();
  // The charts (2.40.0): month by month, categories, pace, net worth.
  for (const title of ["Month by month", "Where the money went", "Spending through the year"]) {
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  }
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /E2E Market/ }).first()).toBeVisible();
  await expect(page.getByText(/Needs at least 20 purchases/)).toBeVisible();
  // Under Loans (its interest is also among the biggest expenses).
  await expect(page.locator("p").filter({ hasText: /^E2E Loan$/ })).toBeVisible();

  for (const tab of ["Overview", "Spending trends", "Monthly summary", "Net worth history",
                     "Investments", "By category", "Money flow", "Tag reports"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
  }
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByText("Income and expenses")).toBeVisible();
});

test("Overview and Tag reports load their own data for the shared period", async ({ page }) => {
  await signIn(page, "/reports");
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByText("Net worth").first()).toBeVisible();
  await page.getByRole("tab", { name: "Tag reports" }).click();
  await expect(page.getByRole("tabpanel")).toBeVisible();
});
