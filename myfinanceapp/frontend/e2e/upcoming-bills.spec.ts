import { expect, test, type Page } from "@playwright/test";
import { amountField, selectOf, signIn } from "./helpers";

// 2.79.0: "Add it" on a bill due this month, and "Last line entered".

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const now = new Date();
const today = iso(now);
/** That day of the month, `back` months ago (its last day when it is shorter). */
const dayOf = (day: number, back = 0) =>
  iso(new Date(now.getFullYear(), now.getMonth() - back,
    Math.min(day, new Date(now.getFullYear(), now.getMonth() - back + 1, 0).getDate())));

async function setUp(page: Page) {
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const post = async (url: string, data: object) => {
    const made = await page.request.post(url, { headers, data });
    expect(made.ok(), await made.text()).toBeTruthy();
    return made.json();
  };
  const checking = (await get("/api/accounts/")).accounts.find((a: any) => a.name === "E2E Checking");
  const food = (await get("/api/categories/hierarchy")).categories.find((c: any) => c.name === "Food");
  const soon = async (payee: string) =>
    (await get("/api/reports/upcoming-bills")).soon.find((b: any) => b.payee === payee);
  const payBill = async (payee: string, day: number, amount: number) => {
    for (const back of [3, 2, 1])
      await post("/api/transactions/", { account_id: checking.id, date: dayOf(day, back), amount: amount + (back === 1 ? 1 : 0),
        destinataire: payee, description: "that month only", tags: "home", type_id: food.id, subtype_id: food.subtypes[1].id });
  };
  return { get, post, soon, payBill, checking, food };
}
/** Loaded afresh from another page: here "/" is the server's own answer. */
async function openDashboard(page: Page) {
  await page.goto("/transactions");
  await page.getByText("Dashboard", { exact: true }).first().click();
}
/** The bills list opens under the month's dial (2.80.0). */
const openBills = (page: Page) => page.getByRole("button", { name: /^Open the bills list/ }).click();

test("Add it opens a bill filled in, a late one on its usual day", async ({ page }) => {
  const { get, soon, payBill, checking, food } = await setUp(page);
  await payBill("E2E Internet", now.getDate(), 30);
  await payBill("E2E Rent", 1, 400);
  for (const [payee, amount] of [["E2E Internet", "31"], ["E2E Rent", "401"]]) {
    const { late, due_date } = await soon(payee);
    if (payee === "E2E Rent") expect(late).toBe(now.getDate() > 1);
    const date = late ? due_date : today;
    await openDashboard(page);
    await openBills(page);
    await page.getByRole("button", { name: `Add it: ${payee}` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/Filled in from your payment of/)).toBeVisible();
    await expect(amountField(dialog)).toHaveValue(amount);
    await expect(amountField(dialog)).toBeFocused();
    await expect(dialog.locator('input[type="date"]').first()).toHaveValue(date);
    await expect(selectOf(dialog, "Subcategory")).toContainText(food.subtypes[1].name);
    // Nothing is saved until it is added.
    expect((await get(`/api/transactions/?search=${payee}`)).total).toBe(3);
    await dialog.getByRole("button", { name: "Add transaction" }).click();
    await expect(dialog).toHaveCount(0);
    // It leaves this month: its next one, when listed, has no button.
    await expect(page.getByRole("button", { name: `Add it: ${payee}` })).toHaveCount(0);
    const lines = (await get(`/api/transactions/?search=${payee}`)).transactions;
    expect(lines).toHaveLength(4);
    expect(lines.find((t: any) => t.date === date)).toMatchObject({ amount: -Number(amount), tags: "home",
      account_id: checking.id, subtype_id: food.subtypes[1].id });
  }
  // Added by mistake: once deleted, the bill is back without loading the page again.
  await page.getByText("Transactions", { exact: true }).first().click();
  await page.getByRole("searchbox").fill("E2E Internet");
  await expect(page.getByText("4 lines matching your search")).toBeVisible();
  await page.locator(".tx-row").first().click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".tx-row")).toHaveCount(3);
  await page.getByText("Dashboard", { exact: true }).first().click();
  await openBills(page);
  const back = page.getByRole("button", { name: "Add it: E2E Internet" });
  await expect(back).toBeVisible();
  // On a narrow screen the button leaves room for the bill's name.
  await page.setViewportSize({ width: 390, height: 844 });
  const name = page.getByRole("listitem").filter({ has: back }).getByText("E2E Internet");
  await expect.poll(async () => (await name.boundingBox())?.width).toBeGreaterThan(70);
  // Said not to be a bill, it leaves the dial at once too.
  const dial = page.getByRole("img", { name: /^Bills to come: / });
  await expect(dial).toHaveAccessibleName(/E2E Internet/);
  await page.getByRole("listitem").filter({ has: back }).getByTitle("Not a bill: hide it").click();
  await expect(dial).not.toHaveAccessibleName(/E2E Internet/);
});

test("Add it on a loan records its payment and lowers what is owed", async ({ page }) => {
  const { get, post, checking } = await setUp(page);
  const { debt_id } = await post("/api/debts/", { creditor: "E2E Family Loan", original_amount: 900, minimum_payment: 45,
    payment_day: now.getDate(), linked_account_id: checking.id, due_date: dayOf(1, 2) });
  await openDashboard(page);
  await openBills(page);
  await page.getByRole("button", { name: "Add it: E2E Family Loan" }).click();
  const dialog = page.getByRole("dialog");
  await expect(selectOf(dialog, "Loan")).toContainText("E2E Family Loan");
  await expect(amountField(dialog)).toHaveValue("45");
  await expect(dialog.locator('input[type="date"]').first()).toHaveValue(today);
  await dialog.getByRole("button", { name: "Add transaction" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add it: E2E Family Loan" })).toHaveCount(0);
  const debt = (await get("/api/debts/")).debts.find((d: any) => d.id === debt_id);
  expect(debt.current_balance).toBe(855);
});

test("the budgets say when a line was last entered", async ({ page }) => {
  const { post, food } = await setUp(page);
  await post("/api/budgets/", { type_id: food.id, amount: 300, start_date: dayOf(1) });
  for (const [entered, text] of [
    [new Date(), "Last line entered today"],
    [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 50), "Last line entered yesterday"],
    [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3, 0, 10), /^Last line entered 3 days ago, on \d+ [A-Z][a-z]+$/],
  ] as [Date, string | RegExp][]) {
    await page.route("**/api/transactions/last-entered", (route) => route.fulfill({ json: { entered_at: entered.toISOString() } }));
    await openDashboard(page);
    await expect(page.getByText(text)).toBeVisible();
    await page.goto("/budgets");
    await expect(page.getByText(text)).toBeVisible();
  }
  // It says nothing about a month that is over.
  await openDashboard(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByText(/^Last line entered/)).toHaveCount(0);
});
