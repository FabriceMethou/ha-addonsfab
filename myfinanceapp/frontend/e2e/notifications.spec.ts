import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the notifications page shows the email settings and the alert history", async ({ page }) => {
  await signIn(page, "/notifications");
  for (const name of ["Email", "Alert thresholds", "Test email", "Alert history", "Setting up email"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText("No alert sent yet.")).toBeVisible();
});
