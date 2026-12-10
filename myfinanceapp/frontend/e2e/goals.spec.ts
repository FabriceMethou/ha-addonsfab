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

// 2.45.0: a monthly investment, a goal with no amount to reach, and the
// estimate in 20 years.

/** The input of a labelled form field (its label is not tied to it). */
const inputOf = (dialog: any, label: string) =>
  dialog
    .locator("div")
    .filter({ has: dialog.page().locator("> label", { hasText: label }) })
    .locator("input")
    .last();
test("a monthly investment, made from the goal window, with its estimate", async ({ page }) => {
  await signIn(page, "/envelopes");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New goal" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Invest each month/ }).click();
  await dialog.getByPlaceholder("e.g. World fund every month").fill("E2E World fund");
  await pick(dialog, "Investment account", "E2E Broker");
  await inputOf(dialog, "Amount to invest each month").fill("300");
  await dialog.getByRole("button", { name: "Create the goal" }).click();

  await expect(page.getByRole("heading", { name: "E2E World fund" })).toBeVisible();
  await expect(page.getByText(/still\s+to invest this month/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "In 20 years" })).toBeVisible();
  await expect(page.getByRole("img", { name: /What it could be worth each year/ })).toBeVisible();

  // Its purchases are entered in the add window, as an investment trade.
  await page.getByRole("button", { name: "Add a purchase" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a goal with no amount to reach keeps going", async ({ page }) => {
  await signIn(page, "/envelopes");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New goal" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("e.g. Summer holidays, New car").fill("E2E Cushion");
  await expect(dialog.getByRole("button", { name: "Create the goal" })).toBeDisabled();
  await inputOf(dialog, "Amount to put aside each month").fill("50");
  await dialog.getByRole("button", { name: "Create the goal" }).click();
  await expect(page.getByText("keeps going, no amount to reach")).toBeVisible();
});

// 2.65.0: the goal's own windows, now each holding its own form.
test("money put aside on a goal card, then moved to another account", async ({ page }) => {
  const headers = await signIn(page, "/envelopes");
  const accounts = (await (await page.request.get("/api/accounts/", { headers })).json()).accounts;
  const checking = accounts.find((a: any) => a.name === "E2E Checking");
  const broker = accounts.find((a: any) => a.name === "E2E Broker");
  const created = await page.request.post("/api/envelopes/", {
    headers,
    data: { name: "E2E Bike", target_amount: 900, account_id: checking.id },
  });
  const goal = (await created.json()).envelope_id;
  await page.reload();
  const card = page
    .locator("div")
    .filter({ has: page.getByRole("heading", { name: "E2E Bike" }) })
    .filter({ has: page.getByRole("button", { name: "Move" }) })
    .last();

  await card.getByRole("button", { name: "Put money aside" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.locator('input[type="number"]').fill("200");
  await dialog.getByRole("button", { name: "Put aside" }).click();
  await expect.poll(async () => (await goalOf(page.request, headers, goal)).current_amount).toBe(200);

  await card.getByRole("button", { name: "Move" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.locator('input[type="number"]')).toHaveValue("200");
  await pick(dialog, "To", "E2E Broker");
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect
    .poll(async () => (await goalOf(page.request, headers, goal)).by_account.map((p: any) => p.account_id))
    .toEqual([broker.id]);
});
