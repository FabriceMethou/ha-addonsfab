import { expect, test } from "@playwright/test";
import { amountField, openAddWindow, pick, signIn } from "./helpers";

// 2.67.0: an expense marked "Holiday" still counts in its budget, shows apart
// on the budget's card, and the card opens the lines it counts.
test("a holiday expense shows apart on its budget, whose card opens its lines", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const categories = (await (await page.request.get("/api/categories/hierarchy", { headers })).json()).categories;
  const food = categories.find((c: any) => c.name === "Food");
  const today = new Date().toISOString().slice(0, 10);
  const made = await page.request.post("/api/budgets/", {
    headers,
    data: { type_id: food.id, amount: 900, period: "monthly", start_date: `${today.slice(0, 7)}-01` },
  });
  expect(made.ok()).toBeTruthy();

  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checking");
  await dialog.getByPlaceholder("Shop, person or employer").fill("E2E Hotel");
  await pick(dialog, "Category", "Food");
  await pick(dialog, "Subcategory", food.subtypes[0].name);
  await amountField(dialog).fill("44");
  await pick(dialog, "What was it for?", "Holiday");
  await dialog.getByRole("button", { name: "Add Transaction" }).click();
  await expect(page.getByText(/added|created/i).first()).toBeVisible();

  await page.goto("/budgets");
  const card = page.getByRole("link", { name: /Food: show the lines/ });
  await expect(card).toContainText("Holiday");
  await card.click();
  await expect(page).toHaveURL(/\/transactions/);
  await expect(page.getByText("E2E Hotel")).toBeVisible();
  await expect(page.getByText("Holiday", { exact: true }).first()).toBeVisible();
});
