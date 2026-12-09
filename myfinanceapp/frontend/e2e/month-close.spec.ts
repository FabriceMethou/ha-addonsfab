import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// 2.50.0: in the new look the close is one line on the dashboard until it is opened.
test("in the new look, closing the month starts from one line", async ({ page }) => {
  const headers = await signIn(page, "/transactions");
  await page.request.put("/api/auth/appearance", { headers, data: { look: "new", theme: "light" } });
  await page.reload();
  await page.getByText("Dashboard", { exact: true }).first().click();
  const state = await (await page.request.get("/api/month-close/", { headers })).json();
  const card = page.locator("section", { has: page.getByRole("heading", { name: `Close ${state.label}` }) });
  const tick = card.getByRole("button", { name: `I've added all my lines for ${state.label}` });
  await expect(card).toBeVisible();
  await expect(tick).toHaveCount(0);
  await card.getByRole("button", { name: /^(Start|Continue)$/ }).click();
  await expect(tick).toBeVisible();
  await card.getByRole("button", { name: "Hide" }).click();
  await expect(tick).toHaveCount(0);
  // Back to the classic look for the next test (same account, same server).
  await page.request.put("/api/auth/appearance", { headers, data: { look: "classic", theme: "light" } });
});

// 2.48.0: closing last month from the dashboard, then its review.
test("last month is closed from the dashboard, and its review arrives", async ({ page }) => {
  // "/" is the API's own answer on the test server: reach the dashboard by the menu.
  const headers = await signIn(page, "/transactions");
  const toDashboard = () => page.getByText("Dashboard", { exact: true }).first().click();
  await toDashboard();
  const state = await (await page.request.get("/api/month-close/", { headers })).json();
  const card = page.locator("section", { has: page.getByRole("heading", { name: `Close ${state.label}` }) });
  await expect(card).toBeVisible();

  // The account still to check opens the statement page on it.
  await expect(card.getByText("E2E Checking")).toBeVisible();
  const account = state.accounts.find((a: any) => a.name === "E2E Checking");
  await expect(card.getByRole("link", { name: "Import statement" }))
    .toHaveAttribute("href", `/reconcile?account=${account.id}`);
  await expect(card.getByText("0 of 2 done")).toBeVisible();
  // ... with that account already chosen.
  await card.getByRole("link", { name: "Import statement" }).click();
  await expect(page.getByRole("combobox").filter({ hasText: "E2E Checking" }).first()).toBeVisible();
  await toDashboard();

  // My tick.
  await card.getByRole("button", { name: `I've added all my lines for ${state.label}` }).click();
  await expect(card.getByText("1 of 2 done")).toBeVisible();
  await expect(card.getByRole("button", { name: /Undo/ })).toHaveAttribute("aria-pressed", "true");

  // In the settings: this account is checked by hand, and the reminders wait.
  await page.goto("/notifications");
  const settings = page.locator("div.glass", { has: page.getByRole("heading", { name: "Month close" }) });
  await settings.getByLabel("How E2E Checking is checked").selectOption("hand");
  await settings.getByLabel("Pause until").fill("2099-01-31");
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Month close settings saved").first()).toBeVisible();

  await toDashboard();
  await expect(card.getByText("Reminders are paused until 31 January.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Import statement" })).toHaveCount(0);
  // Checking it by hand was the last thing: the review goes.
  await card.getByRole("button", { name: "I've checked it" }).click();
  await expect(card.getByText(`${state.label} is closed`)).toBeVisible();
  await page.getByRole("button", { name: /^Notifications, \d+ unread$/ }).click();
  await expect(page.getByText(`${state.label}: the monthly review`)).toBeVisible();
});

