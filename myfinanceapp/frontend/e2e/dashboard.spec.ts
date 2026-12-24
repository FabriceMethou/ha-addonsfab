import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const now = new Date();
/** That day of the month, `back` months ago. */
const dayOf = (day: number, back = 0) => {
  const d = new Date(now.getFullYear(), now.getMonth() - back, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// 2.80.0: the month in progress; the other blocks are hidden until chosen.
test("the dashboard shows the month, and any other block once chosen", async ({ page }) => {
  await signIn(page, "/transactions");
  await page.getByText("Dashboard", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: /^On the \d+(st|nd|rd|th) you will have about$/ })).toBeVisible();
  // The test purchase is 10 days old: early in a month it sits in the one before.
  if (now.getDate() <= 10) await page.getByRole("button", { name: "Previous month" }).click();

  await expect(page.getByRole("heading", { name: /^Who spent what in / })).toBeVisible();
  // Where the savings went, under Saved.
  await expect(page.getByRole("button", { name: /^Saved:/ })).toContainText(/in cash|Invested|investments/);
  await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit dashboard" }).click();
  for (const label of ["The end of the month and the bills to come", "Money in, spent, saved", "Budgets",
                       "Outside the budgets, and who spent what"]) {
    await expect(page.getByRole("button", { name: `Hide ${label}`, exact: true })).toBeVisible();
  }
  for (const label of ["What you own, minus debts", "Accounts", "Where the money went", "Where the money came from",
                       "In and out, last 6 months", "Spending forecast", "Savings goals", "Investments"]) {
    await page.getByRole("button", { name: `Show ${label}`, exact: true }).click();
  }
  await expect(page.getByRole("link", { name: "See accounts →" })).toHaveAttribute("href", "/accounts");
  for (const name of ["Accounts", "Where the money came from", "Where the money went", "What you own, minus debts",
                      "Investments"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: /^(Spending forecast|Likely spent by the end of .*)$/ })).toBeVisible();
  await page.getByRole("button", { name: "Back to the usual layout" }).click();
  await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toHaveCount(0);
});

test("a salary still to come counts for the end of the month, and never for another month", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const post = async (url: string, data: object) => {
    const made = await page.request.post(url, { headers, data });
    expect(made.ok(), await made.text()).toBeTruthy();
    return made.json();
  };
  const checking = (await get("/api/accounts/")).accounts.find((a: any) => a.name === "E2E Checking");
  const categories = (await get("/api/categories/hierarchy")).categories;
  const salary = categories.find((c: any) => c.name === "Salary");
  const food = categories.find((c: any) => c.name === "Food");
  const pay = (date: string) => post("/api/transactions/", {
    account_id: checking.id, date, amount: 2000, destinataire: "E2E Work", type_id: salary.id,
    subtype_id: salary.subtypes.find((s: any) => s.name === "Monthly Salary").id });
  const made: number[] = [];
  for (const back of [3, 2, 1]) made.push((await pay(dayOf(28, back))).transaction_id);
  const budget = await post("/api/budgets/", { type_id: food.id, amount: 5000, start_date: dayOf(1, 3) });

  const toDashboard = () => page.getByText("Dashboard", { exact: true }).first().click();
  await page.reload();
  await toDashboard();
  const dial = page.getByRole("img", { name: /^Bills to come: .* Today is day / });
  await expect(dial).toHaveAccessibleName(/Salary .* on day 28/);
  await expect(page.getByText("Salaries to come")).toBeVisible();
  await expect(page.getByRole("button", { name: /^On track to / })).toBeVisible();
  await expect(page.getByText(/ (a day|for today)$/).first()).toBeVisible();

  // The month before: its own figures, nothing of what is still to come.
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("button", { name: /^Saved:/ })).toBeVisible();
  await expect(page.getByText(/ (a day|for today)$/)).toHaveCount(0);
  await expect(dial).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Needs you" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to this month" }).click();

  // Once it is in, it is money in and no longer awaited.
  made.push((await pay(dayOf(now.getDate()))).transaction_id);
  await page.goto("/transactions");
  await toDashboard();
  await expect(page.getByRole("button", { name: /^Money in: / })).toContainText("2,000");
  await expect(page.getByText("Salaries to come")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Saved:/ })).toBeVisible();

  for (const id of made) await page.request.delete(`/api/transactions/${id}`, { headers });
  await page.request.delete(`/api/budgets/${budget.budget_id ?? budget.id}`, { headers });
});
