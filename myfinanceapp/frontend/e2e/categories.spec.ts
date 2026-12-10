import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a category is added from its own window", async ({ page }) => {
  await signIn(page, "/categories");
  await page.getByRole("button", { name: "Add category" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("E2E Hobbies");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("E2E Hobbies").first()).toBeVisible();
});
