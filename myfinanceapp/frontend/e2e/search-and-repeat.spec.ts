import { expect, test, type Page } from "@playwright/test";
import { amountField, selectOf, signIn } from "./helpers";

// 2.78.0: one search box, and "Add again" on a line.

const today = (ago = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - ago);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search a shop, a note or an amount" });
const rows = (page: Page) => page.locator(".tx-row");

async function setUp(page: Page) {
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const categories = (await get("/api/categories/hierarchy")).categories;
  const accounts = (await get("/api/accounts/")).accounts;
  const add = async (data: object) => {
    const made = await page.request.post("/api/transactions/", { headers, data });
    expect(made.ok(), await made.text()).toBeTruthy();
    return (await made.json()).transaction_id;
  };
  return {
    get,
    add,
    food: categories.find((c: any) => c.name === "Food"),
    transfer: categories.find((c: any) => c.name === "Transfer"),
    checking: accounts.find((a: any) => a.name === "E2E Checking"),
    other: accounts.find((a: any) => a.name !== "E2E Checking" && a.currency === "EUR"),
  };
}

test("the search box finds a shop, a note or an amount, with its totals", async ({ page }) => {
  const { add, food, checking } = await setUp(page);
  const line = { account_id: checking.id, date: "2024-03-04", type_id: food.id, subtype_id: food.subtypes[0].id };
  await add({ ...line, amount: 731.25, destinataire: "Søgeplads", description: "Crème brûlée torch" });
  await add({ ...line, amount: 732.5, destinataire: "Søgeplads" });
  await page.reload();
  await searchBox(page).fill("søgeplads");
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText("2 lines matching your search")).toBeVisible();
  await expect(page.getByText("€1,463.75").first()).toBeVisible();
  await searchBox(page).fill("creme");
  await expect(rows(page)).toHaveCount(1);
  await searchBox(page).fill("732,50");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).getByText("€732.50")).toBeVisible();
  // Not one of the filters, and a way out when nothing is found.
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
  await searchBox(page).fill("nothing like this");
  await expect(page.getByText('No shop, note or amount matches "nothing like this".')).toBeVisible();
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(searchBox(page)).toHaveValue("");
  await expect(rows(page).first()).toBeVisible();
});

test("Add again opens the same line dated today, and saves only when added", async ({ page }) => {
  const { add, get, food, checking } = await setUp(page);
  await add({ account_id: checking.id, date: "2024-05-06", due_date: "2024-06-01", amount: 17.3, destinataire: "Repeat Shop",
    description: "only that day", tags: "weekly", occasion: "holiday", type_id: food.id, subtype_id: food.subtypes[1].id });
  await page.reload();
  await searchBox(page).fill("Repeat Shop");
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().click();
  await page.getByRole("button", { name: "Add again" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Filled in from your line of/)).toBeVisible();
  await expect(amountField(dialog)).toHaveValue("17.3");
  await expect(amountField(dialog)).toBeFocused();
  await expect(dialog.locator('input[type="date"]').first()).toHaveValue(today());
  await expect(selectOf(dialog, "Subcategory")).toContainText(food.subtypes[1].name);
  // The amount is selected: typing replaces it.
  await page.keyboard.type("18.4");
  await expect(amountField(dialog)).toHaveValue("18.4");
  expect((await get("/api/transactions/?search=Repeat Shop")).total).toBe(1);
  await dialog.getByRole("button", { name: "Add transaction" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);
  const [line] = (await get("/api/transactions/?search=Repeat Shop")).transactions;
  expect(line).toMatchObject({ date: today(), amount: -18.4, account_id: checking.id, tags: "weekly",
    destinataire: "Repeat Shop", type_id: food.id, subtype_id: food.subtypes[1].id, occasion: null, due_date: null });
  expect(line.description || "").not.toContain("only that day");
});

test("Add again on the receiving side of a transfer keeps its direction", async ({ page }) => {
  const { add, get, transfer, checking, other } = await setUp(page);
  // After the accounts were opened: an older line has no receiving side.
  await add({ account_id: checking.id, date: today(20), amount: 641.07, type_id: transfer.id,
    subtype_id: transfer.subtypes[0].id, transfer_account_id: other.id });
  await page.reload();
  await searchBox(page).fill("641.07");
  await expect(rows(page)).toHaveCount(2);
  await rows(page).filter({ hasText: "From E2E Checking" }).click();
  await page.getByRole("button", { name: "Add again" }).click();
  const dialog = page.getByRole("dialog");
  await expect(selectOf(dialog, "To account")).toContainText(other.name);
  await dialog.getByRole("button", { name: "Add transaction" }).click();
  await expect(rows(page)).toHaveCount(4);
  const made = (await get("/api/transactions/?search=641.07")).transactions.filter((t: any) => t.date === today());
  expect(made.map((t: any) => [t.account_id, t.amount]).sort((a: any, b: any) => a[1] - b[1]))
    .toEqual([[checking.id, -641.07], [other.id, 641.07]]);
});

test("a loan payment or a trade cannot be added again", async ({ page }) => {
  const { get } = await setUp(page);
  const lines = (await get("/api/transactions/?limit=500")).transactions;
  const tied = ["loan_payment", "trade"].map((o) => lines.find((t: any) => t.origin === o)).filter(Boolean);
  expect(tied.length).toBeGreaterThan(0);
  for (const t of tied) {
    await searchBox(page).fill(Math.abs(t.amount).toFixed(2));
    await expect(page.getByText(/matching your search/)).toBeVisible();
    const row = rows(page).filter({ hasText: t.origin === "trade" ? "Trade" : "Loan payment" }).first();
    await row.click();
    await expect(row.getByText("Account", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Add again" })).toHaveCount(0);
  }
});
