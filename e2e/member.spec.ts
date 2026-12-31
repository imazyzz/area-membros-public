import { expect, test } from "@playwright/test";

// Test member with an active `principal` entitlement, created in the seeded local database.
const email = process.env.E2E_EMAIL ?? "";
const password = process.env.E2E_PASSWORD ?? "";

test("member sees module 1 open, the locked trail and a working PDF link", async ({ page }) => {
  expect(email && password, "set E2E_EMAIL and E2E_PASSWORD in .env.test.local").toBeTruthy();
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL("/");

  const module1 = page.getByRole("link", { name: /Módulo 01/ });
  await expect(module1).toBeVisible();
  // Trail is locked for a `principal`-only member: lock card with the Trilha checkout link.
  await expect(page.locator('a[href="https://checkout.example.com/oferta_2"]')).toHaveText(/Ver como liberar/);

  await module1.click();
  const pdf = page.locator('a[href^="/api/files/"]').first();
  const href = await pdf.getAttribute("href");
  expect(href).toBeTruthy();
  const res = await page.request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
});
