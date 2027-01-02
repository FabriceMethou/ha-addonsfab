import { expect, test } from "@playwright/test";
import { makePdf, openAddWindow, pick, signIn } from "./helpers";

// 2.46.0: a Trade Republic PDF statement (invented, laid out as the real one)
// on the Import bank statement page: what is missing, the shares check, and
// "Add" on a savings-plan line opening the investment trade.

const E = " €";
const COL = { date: 74.44, type: 101.36, desc: 145.8, in: 402.08, out: 441.64, balance: 481.24 };
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
const french = (d: Date) => `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

function line(top: number, day: Date, type: string, text: string, money: string, balance: string, moneyIn = false) {
  const [dd, mm, yyyy] = french(day).split(" ");
  const mid = top - 7.5;
  return [
    [COL.date, top, dd], [COL.date, mid, mm], [COL.date, top - 15, yyyy],
    [COL.type, mid, type], [COL.desc, mid, text],
    [moneyIn ? COL.in : COL.out, mid, money + E], [COL.balance, mid, balance + E],
  ] as [number, number, string][];
}

function statement() {
  const words: [number, number, string][] = [
    [73.7, 732.7, "TRADE REPUBLIC BANK GMBH, BRANCH FRANCE"],
    [387, 697, "DATE"], [425.6, 696.8, `${french(daysAgo(12))} - ${french(daysAgo(2))}`],
    [74.4, 580.1, "Compte courant"], [161.4, 580.1, "1000,00" + E], [271.5, 580.1, "0,00" + E],
    [349.4, 580.1, "117,50" + E], [482.7, 580.1, "882,50" + E],
    [COL.in, 494.8, "ENTRÉE"], [COL.out, 494.8, "SORTIE"], [COL.date, 491.9, "DATE"],
    [COL.type, 491.9, "TYPE"], [COL.desc, 491.9, "DESCRIPTION"], [502.05, 491.9, "SOLDE"],
    ...line(472.6, daysAgo(10), "Avoir", "E2E Market", "80,00", "920,00"),
    ...line(433.4, daysAgo(9), "Avoir", "NEW SHOP 1234567", "12,50", "907,50"),
    ...line(394.2, daysAgo(8), "Exécution", "Savings plan execution IE00E2E00001 E2E Fund, quantity: 0.5", "25,00", "882,50"),
    [74, 80, "Trade Republic Bank GmbH, Branch France"],
  ];
  return makePdf([words]);
}

test("A Trade Republic statement shows what is missing and opens a savings-plan buy as a trade", async ({ page }) => {
  await signIn(page, "/reconcile");
  await pick(page.locator("body"), "Account", "E2E Checking");
  await page.locator("#csv-file").setInputFiles({ name: "Account.pdf", mimeType: "application/pdf", buffer: statement() });
  // 2.47.0: the dates come from the file, before comparing.
  await expect(page.getByTestId("statement-preview")).toContainText("Trade Republic statement from");
  await expect(page.getByRole("button", { name: "Change the dates" })).toBeVisible();
  await page.getByRole("button", { name: "Upload and compare" }).click();

  await expect(page.getByText(/Trade Republic statement, lines from/)).toBeVisible();
  await expect(page.getByText(/the statement on/).first()).toBeVisible();
  await expect(page.getByText("On the statement, not in the app (2)")).toBeVisible();
  await expect(page.getByText("Shares bought: 1 security differs from the statement")).toBeVisible();

  const buy = page.getByRole("row", { name: /Savings plan execution/ });
  await buy.getByRole("button", { name: "Add" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/From the statement/)).toBeVisible();
  await expect(dialog.locator('input[value="0.5"]')).toHaveCount(1);
});

// 2.47.0: a Caisse d'Épargne statement (invented, laid out as the real one):
// the dates read from the file, the line found in the app, and the summary's
// other account, not in the app yet.
const dmy = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

function caisseEpargne() {
  const top = (words: [number, number, string][]) =>
    words.map(([x, y, t]) => [x, 841 - y, t] as [number, number, string]);
  const summary = (y: number, label: string, number: string, amount: string) =>
    [[43, y, label], [241, y, "N°"], [252, y, "12135"], [276, y, "00300"], [301, y, number],
     [379, y, "Solde au"], [413, y, dmy(daysAgo(2))], [526, y, "+"], [533, y, amount]] as [number, number, string][];
  const balance = (y: number, day: Date, amount: string) =>
    [[51, y, "SOLDE"], [81, y, "CREDITEUR"], [130, y, "AU"], [143, y, dmy(day)],
     [524, y, "+"], [531, y, amount]] as [number, number, string][];
  return makePdf([top([
    [43, 285, `Votre relevé de comptes N° 7 au ${dmy(daysAgo(2))}`],
    [44, 314, "LA CAISSE D'EPARGNE VOUS INFORME"],
    ...summary(394, "COMPTE DE DEPOT", "11111111111", "4 820,00"),
    ...summary(412, "LIV.A EN CPTE", "22222222222", "50,00"),
    [43, 480, "COMPTE DE DEPOT"], [130, 480, "- N°"], [150, 480, "11111111111"],
    ...balance(495, daysAgo(13), "4 900,00"),
    [54, 510, dmy(daysAgo(10))], [122, 510, dmy(daysAgo(10))], [184, 510, "CB E2E MARKET"],
    [517, 510, "-"], [528, 510, "80,00"],
    ...balance(525, daysAgo(2), "4 820,00"),
  ])]);
}

test("A Caisse d'Épargne statement reads its dates and shows every account of its summary", async ({ page }) => {
  await signIn(page, "/reconcile");
  await pick(page.locator("body"), "Account", "E2E Checking");
  await page.locator("#csv-file").setInputFiles({ name: "RELEVES.pdf", mimeType: "application/pdf", buffer: caisseEpargne() });

  await expect(page.getByTestId("statement-preview")).toContainText("Caisse d'Épargne statement from");
  await expect(page.getByTestId("statement-preview")).toContainText("1 line for this account");
  await page.getByRole("button", { name: "Upload and compare" }).click();

  const accounts = page.getByTestId("statement-accounts");
  await expect(accounts).toBeVisible();
  await expect(accounts.getByText("LIV.A EN CPTE")).toBeVisible();
  await expect(accounts.getByText("Not compared")).toBeVisible();
  await expect(page.getByText("Found in the app")).toBeVisible();
});

// 2.49.0: Revolut's CSV (invented): no column layout to choose, the dates
// from the file's name, and the line with its fee found in the app.
test("A Revolut statement is compared without choosing columns", async ({ page }) => {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const csv =
    "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n" +
    `Card Payment,Current,${iso(daysAgo(10))} 10:00:00,${iso(daysAgo(10))} 10:00:00,E2E Market,-79.50,0.50,EUR,COMPLETED,920\n` +
    `Card Payment,Current,${iso(daysAgo(9))} 10:00:00,${iso(daysAgo(9))} 10:00:00,NOK Kiosk,-20,0,NOK,COMPLETED,80\n`;
  const name = `account-statement_${iso(daysAgo(12))}_${iso(daysAgo(2))}_en-us_e2e.csv`;

  await signIn(page, "/reconcile");
  await pick(page.locator("body"), "Account", "E2E Checking");
  await page.locator("#csv-file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByTestId("statement-preview")).toContainText("Revolut statement from");
  await page.getByRole("button", { name: "Upload and compare" }).click();

  await expect(page.getByText(/Revolut statement, lines from/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Found in the app")).toBeVisible();
  await expect(page.getByTestId("statement-accounts")).toContainText("Revolut NOK");
});

// 2.81.0: a line added twice with an old date, after the account was checked:
// the add window says so, and the next statement names it.
test("An old line entered twice is warned about, then named by the statement", async ({ page }) => {
  const iso = (ago: number) => daysAgo(ago).toISOString().slice(0, 10);
  const headers = await signIn(page, "/transactions");
  const get = async (url: string) => (await page.request.get(url, { headers })).json();
  const post = async (url: string, data: any) => {
    const made = await page.request.post(url, { headers, data });
    expect(made.ok()).toBeTruthy();
    return made.json();
  };
  const owner = (await get("/api/accounts/")).accounts[0].owner_id;
  await post("/api/accounts/banks/", { name: "E2E Checked Bank" });
  const bank = (await get("/api/accounts/banks/all")).banks.find((b: any) => b.name === "E2E Checked Bank").id;
  await post("/api/accounts/", { name: "E2E Checked", bank_id: bank, owner_id: owner, account_type: "checking",
    balance: 1000, opening_balance: 1000, currency: "EUR", opening_date: iso(90) });
  const id = (await get("/api/accounts/")).accounts.find((a: any) => a.name === "E2E Checked").id;
  const food = (await get("/api/categories/hierarchy")).categories.find((c: any) => c.name === "Food");
  const spend = (ago: number, amount: number, shop: string) => post("/api/transactions/", { account_id: id,
    date: iso(ago), amount, destinataire: shop, type_id: food.id, subtype_id: food.subtypes[0].id });
  await spend(50, 300, "Checked Caterer");
  await post("/api/reconciliation/complete", { account_id: id, validation_date: iso(20), actual_balance: 700,
    matched_count: 1, added_count: 0, flagged_count: 0 });
  await spend(5, 20, "Checked Bakery");
  await page.reload();

  const dialog = await openAddWindow(page);
  await pick(dialog, "Account", "E2E Checked");
  await expect(dialog.getByText(/agreed with the bank on/)).toHaveCount(0);
  await dialog.locator('input[type="date"]').first().fill(iso(50));
  await expect(dialog.getByText(/E2E Checked.* agreed with the bank on/)).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/add.png` });
  await page.keyboard.press("Escape");
  await spend(50, 300, "Checked Party");

  await page.goto("/reconcile");
  await pick(page.locator("body"), "Account", "E2E Checked");
  const line = (ago: number, name: string, amount: number, balance: number) =>
    `Card Payment,Current,${iso(ago)} 10:00:00,${iso(ago)} 10:00:00,${name},${amount},0,EUR,COMPLETED,${balance}\n`;
  const csv = "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\n" +
    line(50, "Checked Caterer", -300, 700) + line(5, "Checked Bakery", -20, 680);
  await page.locator("#csv-file").setInputFiles({ name: `account-statement_${iso(60)}_${iso(2)}_en-us_e2e.csv`,
    mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Upload and compare" }).click();

  const before = page.getByTestId("before-start");
  await expect(before).toContainText("Maybe entered twice");
  await before.scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/before.png` });
  await before.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
  await expect(page.getByText(/The app agrees with the statement on/)).toBeVisible();
  await expect(before).toHaveCount(0);
});

// 2.82.0: Caisse d'Épargne's CSV (invented): no columns to choose, and as the
// file gives no balance, "Mark as checked" asks for it instead of saving 0.
test("A Caisse d'Épargne CSV is compared, and its balance is asked for", async ({ page }) => {
  const day = (d: Date, sep = "/") =>
    [String(d.getDate()).padStart(2, "0"), String(d.getMonth() + 1).padStart(2, "0"), d.getFullYear()].join(sep);
  const csv =
    "Date de comptabilisation;Libelle simplifie;Libelle operation;Reference;Informations complementaires;Type operation;Categorie;Sous categorie;Debit;Credit;Date operation;Date de valeur;Pointage operation\r\n" +
    `${day(daysAgo(9))};GIFT;VIR SEPA MME JANE DOE;R1;Gift;Virement recu;C;S;;+50,00;${day(daysAgo(9))};${day(daysAgo(9))};0\r\n`;
  const name = `operations_01234567890_${day(daysAgo(12), "")}_${day(daysAgo(2), "")}.csv`;

  await signIn(page, "/reconcile");
  await pick(page.locator("body"), "Account", "E2E Checking");
  await page.locator("#csv-file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByTestId("statement-preview")).toContainText("Caisse d'Épargne statement from");
  await page.getByRole("button", { name: "Upload and compare" }).click();

  await expect(page.getByText(/Caisse d'Épargne statement, lines from/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/This file does not give the account's balance/)).toBeVisible();

  await page.getByRole("button", { name: "Mark as checked" }).click();
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "Mark as checked" });
  await expect(save).toBeDisabled();
  await dialog.getByLabel(/Balance at your bank on/).fill("123.45");
  await page.screenshot({ path: "test-results/ce-csv.png" });
  const sent = page.waitForRequest((r) => r.url().includes("/reconciliation/complete"));
  await save.click();
  expect((await sent).postDataJSON().actual_balance).toBe(123.45);
});
