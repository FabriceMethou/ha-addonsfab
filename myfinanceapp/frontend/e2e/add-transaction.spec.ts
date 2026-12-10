import { expect, test } from "@playwright/test";
import { amountField, openAddWindow, pick, selectOf, signIn } from "./helpers";

const rowsOf = async (request: any, headers: Record<string, string>) =>
  (await (await request.get("/api/transactions/?limit=100", { headers })).json()).transactions;

test("an expense: categories only the app writes are not offered", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);

  await pick(dialog, "Account", "E2E Checking");

  await selectOf(dialog, "Category").click();
  await expect(page.getByRole("option", { name: "Debt Principal" })).toHaveCount(0);
  await page.getByRole("option", { name: "Debt", exact: true }).click();
  await selectOf(dialog, "Subcategory").click();
  await expect(page.getByRole("option", { name: "Bank Fee" })).toBeVisible();
  await expect(page.getByRole("option", { name: "E2E Loan" })).toHaveCount(0);
  await page.getByRole("option", { name: "Bank Fee" }).click();

  await amountField(dialog).fill("12.5");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect(page.getByText(/added|created/i).first()).toBeVisible();

  const row = (await rowsOf(page.request, headers)).find((t: any) => t.amount === -12.5);
  expect(row.subtype_name).toBe("Bank Fee");
});

test("a refund: starts from who was paid and lowers that expense", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);

  await pick(dialog, "Account", "E2E Checking");
  await pick(dialog, "Category", "Refund / Reimbursement");
  await dialog.locator("#refund-paid-to").fill("E2E Market");
  await dialog.locator("li", { hasText: "E2E Market" }).first().click();
  await dialog.getByLabel("Expenses paid to E2E Market").getByRole("button").first().click();
  await amountField(dialog).fill("30");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();

  await expect
    .poll(async () => (await rowsOf(page.request, headers)).find((t: any) => t.refund_of)?.amount)
    .toBe(30);
});

test("Record refund opens the same window on that expense", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  // Oldest first from the end: the refund made by the test above is newer.
  await page.getByText("E2E Market").last().click();
  await page.getByRole("button", { name: "Record refund" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Add Transaction").first()).toBeVisible();
  await amountField(dialog).fill("5");
  await dialog.getByLabel("Paid back by").fill("E2E Insurer");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();

  await expect
    .poll(async () => (await rowsOf(page.request, headers)).find((t: any) => t.destinataire === "E2E Insurer")?.amount)
    .toBe(5);
});

test("a loan payment: writes interest and capital and moves the loan", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);

  await pick(dialog, "Account", "E2E Checking");
  await pick(dialog, "Category", "Loan payment");
  await pick(dialog, "Loan", "E2E Loan");
  await amountField(dialog).fill("100");
  await dialog.getByRole("button", { name: /Add transaction|Record/i }).click();

  await expect
    .poll(async () => {
      const debts = await (await page.request.get("/api/debts/", { headers })).json();
      return debts.debts?.[0]?.current_balance ?? debts[0]?.current_balance;
    })
    .toBeLessThan(910);
});

// 2.53.0: an ordinary line starts with the amount and the shop; owner, due
// date, description and tags wait under "More".
test("the add window keeps the rarely used fields under More", async ({ page }) => {
  await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);
  await expect(amountField(dialog)).toBeVisible();
  await expect(dialog.getByPlaceholder("Shop, person or employer")).toBeVisible();
  await expect(dialog.getByText("Choose the account")).toBeVisible();
  await expect(dialog.locator("#transaction-description")).toHaveCount(0);
  await dialog.getByRole("button", { name: /^More/ }).click();
  await expect(dialog.locator("#transaction-description")).toBeVisible();
  await expect(selectOf(dialog, "Owner")).toBeVisible();
});

test("a transfer: picks the other account and writes both sides", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);

  await pick(dialog, "Account", "E2E Checking");
  await selectOf(dialog, "Category").click();
  await page.getByRole("option", { name: "Transfer", exact: true }).click();
  await selectOf(dialog, "Subcategory").click();
  await page.getByRole("option").first().click();
  await pick(dialog, "To account", "E2E Broker");
  await amountField(dialog).fill("42");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();

  await expect
    .poll(async () =>
      (await rowsOf(page.request, headers))
        .filter((t: any) => Math.abs(t.amount) === 42 && t.linked_transfer_id)
        .map((t: any) => t.amount)
        .sort(),
    )
    .toEqual([-42, 42]);
});
