import { expect, test } from "@playwright/test";
import { makePdf, pick, signIn } from "./helpers";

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
  await page.getByRole("button", { name: "Upload & Compare" }).click();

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
