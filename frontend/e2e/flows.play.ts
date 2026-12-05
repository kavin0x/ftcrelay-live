import { expect, test } from "@playwright/test";

test("home, match, and certificate check are reachable", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Get started")).toBeVisible();
  await page.goto("/match");
  await expect(page.getByRole("heading", { name: "What are you stuck on?" })).toBeVisible();
  await page.getByRole("link", { name: "Java" }).click();
  await expect(page).toHaveURL(/topic=Java/);
  await page.goto("/verify/missing-code");
  await expect(page.getByRole("heading", { name: "Check a certificate" })).toBeVisible();
});
