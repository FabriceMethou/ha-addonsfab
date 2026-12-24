import { expect, test, type Locator, type Page } from "@playwright/test";
import { amountField, openAddWindow, pick, selectOf, signIn } from "./helpers";

// 2.77.0: the shop fills the category and the account, and the window is ready
// for the next line.

const day = (ago: number) => {
  const d = new Date();
  d.setDate(d.getDate() - ago);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const shopField = (dialog: any) => dialog.getByPlaceholder("Shop, person or employer");

/** Lines already filed for a shop: `subs` says under which Food subcategory. */
async function setUp(page: Page, shop: string, subs: number[]) {
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const food = (await get("/api/categories/hierarchy")).categories.find((c: any) => c.name === "Food");
  const account = (await get("/api/accounts/")).accounts.find((a: any) => a.name === "E2E Checking");
  for (const [i, sub] of subs.entries()) {
    const made = await page.request.post("/api/transactions/", {
      headers,
      data: { account_id: account.id, date: day(40 + i), amount: 3 + i, destinataire: shop,
        type_id: food.id, subtype_id: food.subtypes[sub].id },
    });
    expect(made.ok()).toBeTruthy();
  }
  await page.reload();
  return { headers, food, dialog: await openAddWindow(page) };
}

test("a known shop fills the category and the account; the next line starts at the amount", async ({ page }) => {
  const { food, dialog } = await setUp(page, "Known Grocer", [0, 0, 0]);
  await expect(amountField(dialog)).toBeFocused();
  await amountField(dialog).fill("21.4");
  await shopField(dialog).fill("known grocer");
  await expect(dialog.getByText(/Suggested from history/)).toBeVisible();
  await expect(selectOf(dialog, "Subcategory")).toContainText(food.subtypes[0].name);
  await expect(selectOf(dialog, "Account")).toContainText("E2E Checking");
  await expect(dialog.getByText(/Last used for known grocer/)).toBeVisible();

  await dialog.getByLabel("One day earlier").click();
  await dialog.getByLabel("One day earlier").click();
  await dialog.getByLabel("One day later").click();
  await expect(dialog.locator('input[type="date"]').first()).toHaveValue(day(1));

  await dialog.getByRole("button", { name: "Add transaction" }).click();
  await expect(amountField(dialog)).toHaveValue("");
  await expect(amountField(dialog)).toBeFocused();
  await expect(selectOf(dialog, "Account")).toContainText("E2E Checking");
  await expect(dialog.locator('input[type="date"]').first()).toHaveValue(day(1));

  // The same line again is announced, and can still be added.
  await expect(dialog.getByText(/Maybe already added/)).toHaveCount(0);
  await amountField(dialog).fill("21.4");
  await shopField(dialog).fill("Known Grocer");
  await expect(dialog.getByText(/Maybe already added: €21\.40 for Known Grocer/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add transaction" })).toBeEnabled();
  await amountField(dialog).fill("21.5");
  await expect(dialog.getByText(/Maybe already added/)).toHaveCount(0);
});

test("a category picked by hand stays; one filled for another shop goes", async ({ page }) => {
  const { food, dialog } = await setUp(page, "Second Grocer", [0, 0, 0]);
  await shopField(dialog).fill("Second Grocer");
  await expect(selectOf(dialog, "Subcategory")).toContainText(food.subtypes[0].name);
  // Another, unknown shop: nothing left over from the first.
  await shopField(dialog).fill("Never Seen Shop");
  await expect(selectOf(dialog, "Subcategory")).toHaveCount(0);
  await expect(dialog.getByText("Choose the account")).toBeVisible();

  await pick(dialog, "Category", "Food");
  await pick(dialog, "Subcategory", food.subtypes[1].name);
  await shopField(dialog).fill("Second Grocer");
  await expect(selectOf(dialog, "Account")).toContainText("E2E Checking");
  await expect(selectOf(dialog, "Subcategory")).toContainText(food.subtypes[1].name);
  await expect(dialog.getByText(/Suggested from history/)).toHaveCount(0);
});

test("a shop filed under several categories is not guessed", async ({ page }) => {
  const { dialog } = await setUp(page, "Mixed Store", [0, 1, 0]);
  await shopField(dialog).fill("Mixed Store");
  // The account shows the shop was looked up.
  await expect(selectOf(dialog, "Account")).toContainText("E2E Checking");
  await expect(selectOf(dialog, "Subcategory")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Suggest category" }).click();
  await expect(dialog.getByText(/67% of the time/)).toBeVisible();
});

test("a new shop: Suggest category says there is nothing yet", async ({ page }) => {
  const { dialog } = await setUp(page, "", []);
  await shopField(dialog).fill("Brand New Shop");
  await dialog.getByRole("button", { name: "Suggest category" }).click();
  await expect(page.getByText(/Nothing filed for "Brand New Shop" yet/).first()).toBeVisible();
});

test("the shops used lately come first", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  const added = await page.request.post("/api/recipients/", { headers, data: { name: "Aardvark Never Used" } });
  expect(added.ok()).toBeTruthy();
  const { dialog } = await setUp(page, "Zebra Shop", [0]);
  await shopField(dialog).click();
  const names = await dialog.locator("li").allTextContents();
  expect(names).toContain("Aardvark Never Used");
  expect(names.indexOf("Zebra Shop")).toBeGreaterThanOrEqual(0);
  expect(names.indexOf("Zebra Shop")).toBeLessThan(names.indexOf("Aardvark Never Used"));
});

test("Enter keeps the shop typed, even when a longer name was used later", async ({ page }) => {
  await setUp(page, "Lind", [0, 0]);
  const { headers, food } = await setUp(page, "Lind Pay", []);
  const account = (await (await page.request.get("/api/accounts/", { headers })).json()).accounts.find((a: any) => a.name === "E2E Checking");
  const made = await page.request.post("/api/transactions/", {
    headers,
    data: { account_id: account.id, date: day(0), amount: 2, destinataire: "Lind Pay", type_id: food.id, subtype_id: food.subtypes[0].id },
  });
  expect(made.ok()).toBeTruthy();
  await page.reload();
  const dialog = await openAddWindow(page);
  await shopField(dialog).fill("lind");
  await expect(dialog.locator("li")).toHaveCount(2);
  await shopField(dialog).press("Enter");
  await expect(shopField(dialog)).toHaveValue("Lind");
});

// 2.77.1: filled in, the window is taller than the screen.
/** The buttons' bar ends where the window ends, wherever it is scrolled: no
 * strip of the form shows below it. */
async function expectFlush(button: Locator) {
  for (const where of [0, 0.5, 1]) {
    const gap = await button.evaluate((el, at) => {
      const box = el.closest("[role=dialog]")!;
      box.scrollTop = (box.scrollHeight - box.clientHeight) * at;
      return box.getBoundingClientRect().bottom - el.parentElement!.getBoundingClientRect().bottom;
    }, where);
    expect(Math.abs(gap), `gap under the buttons, scrolled to ${where}`).toBeLessThanOrEqual(2);
  }
}

test("the Add button stays in view on a filled line, and on a trade", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { dialog } = await setUp(page, "Tall Grocer", [0, 0, 0]);
  await amountField(dialog).fill("8");
  await shopField(dialog).fill("Tall Grocer");
  await expect(dialog.getByText(/Suggested from history/)).toBeVisible();
  const add = dialog.getByRole("button", { name: "Add transaction" });
  await expect(add).toBeInViewport({ ratio: 1 });
  // The last field is not left behind the buttons.
  const more = dialog.getByRole("button", { name: /^More/ });
  await more.focus();
  const [field, button] = [await more.boundingBox(), await add.boundingBox()];
  expect(field!.y + field!.height).toBeLessThanOrEqual(button!.y);
  await expectFlush(add);

  await dialog.getByRole("combobox").first().click();
  await page.getByRole("option", { name: /^Investment: buy, sell/ }).click();
  const record = dialog.getByRole("button", { name: "Record trade" });
  await expect(record).toBeInViewport({ ratio: 1 });
  await expectFlush(record);
});
