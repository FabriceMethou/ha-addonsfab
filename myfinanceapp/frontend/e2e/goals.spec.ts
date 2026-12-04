import { expect, test } from "@playwright/test";
import { amountField, openAddWindow, pick, signIn } from "./helpers";

// 2.42.0: savings goals from the add window.
const goalOf = async (request: any, headers: Record<string, string>, id: number) =>
  (await (await request.get("/api/envelopes/", { headers })).json()).envelopes.find(
    (g: any) => g.id === id,
  );

test("money put aside and an expense paid from a goal, from the add window", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const account = (await (await page.request.get("/api/accounts/", { headers })).json()).accounts.find(
    (a: any) => a.name === "E2E Checking",
  );
  const created = await page.request.post("/api/envelopes/", {
    headers,
    data: { name: "E2E Holidays", target_amount: 1000, account_id: account.id },
  });
  const goal = (await created.json()).envelope_id;
  await page.reload();
  // The page draws its add button once loaded: wait, or two are briefly found.
  await page.waitForLoadState("networkidle");

  // Put aside for a goal
  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checking");
  await pick(dialog, "Category", "Put aside for a goal");
  await pick(dialog, "Savings goal", "E2E Holidays");
  await amountField(dialog).fill("300");
  await dialog.getByRole("button", { name: "Put aside" }).click();
  await expect(page.getByText("Money put aside for the goal").first()).toBeVisible();
  await expect.poll(async () => (await goalOf(page.request, headers, goal)).current_amount).toBe(300);

  // An expense paid from it: the window stays open for the next line,
  // account and date kept.
  await pick(dialog, "Category", "Food");
  await pick(dialog, "Subcategory", "Groceries");
  await amountField(dialog).fill("120");
  await pick(dialog, "Paid from a savings goal (optional)", "E2E Holidays");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect.poll(async () => (await goalOf(page.request, headers, goal)).current_amount).toBe(180);
});

test("the savings goals page says what each month asks", async ({ page }) => {
  const headers = await signIn(page, "/envelopes");
  await page.request.post("/api/envelopes/", {
    headers,
    data: { name: "E2E Car", target_amount: 1200, monthly_amount: 100 },
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Savings goals", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "E2E Car" })).toBeVisible();
  await expect(page.getByText(/still to put aside this month/).first()).toBeVisible();
});
