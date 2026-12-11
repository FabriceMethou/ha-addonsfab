import { expect, test } from "@playwright/test";
import { openAddWindow, pick, selectOf, signIn } from "./helpers";

// 2.68.0: everything about investing is one entry at the top of the add
// window's category list: a buy, a sale, a dividend or an account fee.
const INVESTMENT = "Investment: buy, sell, dividend, fee";

const linesOf = async (page: any, headers: Record<string, string>, params = "") =>
  (await (await page.request.get(`/api/transactions/?limit=100${params}`, { headers })).json()).transactions;

test("the investment entry comes first in the category list", async ({ page }) => {
  await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);
  await selectOf(dialog, "Category").click();
  await expect(page.getByRole("option").first()).toHaveText("Refund / Reimbursement");
  await expect(page.getByRole("option", { name: INVESTMENT })).toBeVisible();
});

test("a dividend and an account fee are recorded from the add window", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const broker = (await (await page.request.get("/api/accounts/", { headers })).json()).accounts
    .find((a: any) => a.name === "E2E Broker");

  // A dividend.
  let dialog = await openAddWindow(page);
  await pick(dialog, "Category", INVESTMENT);
  await pick(dialog, "Investment account", "E2E Broker");
  await pick(dialog, "Security", "E2E Fund");
  await pick(dialog, "Type", "Dividend");
  await dialog.getByLabel("Amount received (net of tax)").fill("7.25");
  await dialog.getByRole("button", { name: "Record trade" }).click();
  await expect
    .poll(async () => (await linesOf(page, headers, `&account_id=${broker.id}`)).some((t: any) => t.amount === 7.25))
    .toBe(true);
  // The window stays open for the next entry.
  await dialog.getByRole("button", { name: "Close" }).last().click();
  await expect(dialog).toHaveCount(0);

  // An account fee: no share or fund, booked on the linked bank account.
  dialog = await openAddWindow(page);
  await pick(dialog, "Category", INVESTMENT);
  await pick(dialog, "Investment account", "E2E Broker");
  await pick(dialog, "Type", "Account fee");
  await expect(selectOf(dialog, "Security")).toHaveCount(0);
  await dialog.getByLabel("Fee charged").fill("4.5");
  await dialog.getByRole("button", { name: "Record fee" }).click();
  await expect
    .poll(async () => (await linesOf(page, headers, `&account_id=${broker.id}`)).find((t: any) => t.amount === -4.5)?.subtype_name)
    .toBe("Account Fees");
});

test("Investment Income points to the investment entry", async ({ page }) => {
  await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checking");
  await pick(dialog, "Category", "Investment Income");
  await dialog.getByRole("button", { name: INVESTMENT }).click();
  await expect(dialog.getByText("Investment account").first()).toBeVisible();
});
