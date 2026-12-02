import { expect, test } from "@playwright/test";
import { amountField, openAddWindow, pick, signIn } from "./helpers";

// 2.33.0: a rule files a new line by itself, and the add window can make one.

const hierarchy = async (request: any, headers: Record<string, string>) =>
  (await (await request.get("/api/categories/hierarchy", { headers })).json()).categories;

test("a rule files the line by its shop", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const food = (await hierarchy(page.request, headers)).find((c: any) => c.name === "Food");
  const target = food.subtypes.find((s: any) => !s.app_owned);
  const made = await page.request.post("/api/categories/rules", {
    headers, data: { match_text: "Rule Market", subtype_id: target.id },
  });
  expect(made.ok()).toBeTruthy();

  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checking");
  await dialog.getByPlaceholder("Select or enter recipient").fill("Rule Market Nord");
  await expect(dialog.getByText(/Filed by your rule: lines with "Rule Market"/)).toBeVisible();
  await amountField(dialog).fill("7.5");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect(page.getByText(/added|created/i).first()).toBeVisible();

  const rows = (await (await page.request.get("/api/transactions/?limit=100", { headers })).json()).transactions;
  expect(rows.find((t: any) => t.amount === -7.5).subtype_id).toBe(target.id);
});

test("the add window makes a rule when asked", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checking");
  await pick(dialog, "Category", "Food");
  const food = (await hierarchy(page.request, headers)).find((c: any) => c.name === "Food");
  await pick(dialog, "Subcategory", food.subtypes.find((s: any) => !s.app_owned).name);
  await dialog.getByPlaceholder("Select or enter recipient").fill("Corner Shop");
  await dialog.getByLabel(/Always file lines from "Corner Shop"/).check();
  await amountField(dialog).fill("4.2");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect(page.getByText(/From now on, lines from "Corner Shop"/).first()).toBeVisible();

  const rules = (await (await page.request.get("/api/categories/rules", { headers })).json()).rules;
  expect(rules.map((r: any) => r.match_text)).toContain("Corner Shop");
});
