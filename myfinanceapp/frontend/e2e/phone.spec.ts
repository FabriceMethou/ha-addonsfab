import { expect, test } from "@playwright/test";
import { pick, signIn } from "./helpers";

// 2.44.1: the page crashed when the new-look dashboard had been opened first
// (it keeps the holdings list in another shape under the same cache name).
test("Phone payments opens after the dashboard, and Modify adds the line", async ({ page }) => {
  await signIn(page, "/transactions");
  await page.getByText("Dashboard", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "This month", exact: true })).toBeVisible();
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
});

// 2.78.0: several ticked, accepted together.
test("ticked payments are accepted together, and one that fails says so", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const post = async (url: string, data: object) => {
    const response = await page.request.post(url, { headers, data });
    expect(response.ok(), await response.text()).toBeTruthy();
  };
  const food = (await get("/api/categories/hierarchy")).categories.find((c: any) => c.name === "Food");
  const account = (await get("/api/accounts/")).accounts.find((a: any) => a.name === "E2E Checking");
  const phoneSaw = (shop: string, amount: string, hoursAgo: number) =>
    post("/api/capture/notifications", { items: [{ package: "de.traderepublic.app", title: shop,
      text: `Spent €${amount} at ${shop}`, posted_at: Date.now() - hoursAgo * 3600_000, key: `batch-${amount}` }] });
  // The first one, added by hand, teaches the shop's category and the account.
  await phoneSaw("Batch Shop", "5.01", 9);
  const first = (await get("/api/phone/proposals?status=new")).proposals.find((p: any) => p.payee === "Batch Shop");
  await post(`/api/phone/proposals/${first.id}/add`, { account_id: account.id, type_id: food.id, subtype_id: food.subtypes[0].id });
  for (const [amount, hours] of [["5.02", 8], ["5.03", 7], ["5.04", 6], ["5.05", 5]] as const) await phoneSaw("Batch Shop", amount, hours);
  await phoneSaw("Never Seen Before", "5.06", 4);

  await page.goto("/phone-payments");
  const tick = (amount: string) => page.getByRole("checkbox", { name: new RegExp(`€${amount} at`) });
  await expect(tick("5.06")).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Accept \d/ })).toHaveCount(0);
  for (const amount of ["5.02", "5.03", "5.04"]) await tick(amount).check();
  await expect(page.getByText("3 payments selected")).toBeVisible();
  // In view wherever the list is scrolled.
  for (const where of [0, 100_000]) {
    await page.evaluate((y) => window.scrollTo(0, y), where);
    await expect(page.getByRole("button", { name: "Accept 3 payments" })).toBeInViewport({ ratio: 1 });
  }
  await tick("5.03").uncheck();
  // Handled on the phone meanwhile.
  const gone = (await get("/api/phone/proposals?status=new")).proposals.find((p: any) => p.amount === 5.04);
  await post(`/api/phone/proposals/${gone.id}/skip`, {});
  await page.getByRole("button", { name: "Accept 2 payments" }).click();
  await expect(page.getByText("1 payment added", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Not added: Expense of €5\.04 at Batch Shop\. This one was already reviewed/)).toBeVisible();
  await expect(tick("5.02")).toHaveCount(0);
  await expect(tick("5.04")).toHaveCount(0);
  await expect(tick("5.03")).toBeVisible();
  await expect(tick("5.05")).toBeVisible();
  const added = (await get("/api/transactions/?search=Batch Shop")).transactions.map((t: any) => t.amount).sort();
  expect(added).toEqual([-5.01, -5.02]);
});
