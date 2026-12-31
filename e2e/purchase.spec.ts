import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Needs E2E=1 on the server (playwright.config.ts sets it) and CAKTO_WEBHOOK_SECRET in .env.test.local.
const secret = process.env.CAKTO_WEBHOOK_SECRET ?? "";
const fixture = JSON.parse(readFileSync("src/test/fixtures/cakto/purchase_approved.json", "utf8")) as {
  data: { id: string; customer: { email: string } };
};
const unique = `e2e${Date.now()}`;
fixture.data.id = `ord-${unique}`;
fixture.data.customer.email = `${unique}@example.test`;
const body = JSON.stringify(fixture);
const password = "senha-e2e-forte-123";

test("signed purchase_approved sends the e-mail, buyer sets a password and sees module 1", async ({ page, request }) => {
  expect(secret, "set CAKTO_WEBHOOK_SECRET in .env.test.local").toBeTruthy();
  const ts = Math.floor(Date.now() / 1000);
  const signature = `v1=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
  const hook = await request.post("/api/webhooks/cakto", {
    data: body,
    headers: { "content-type": "application/json", "x-cakto-timestamp": String(ts), "x-cakto-signature": signature },
  });
  expect(hook.status()).toBe(200);

  // E-mail goes out in after(); poll until captured.
  const to = fixture.data.customer.email;
  let text = "";
  await expect.poll(async () => {
    const res = await request.get(`/api/test/last-email?to=${encodeURIComponent(to)}`);
    text = res.ok() ? ((await res.json()) as { text: string }).text : "";
    return text;
  }).toContain("/definir-senha?token=");
  // The link carries the product host; open it on the test server instead.
  const token = /definir-senha\?token=([^\s"<&]+)/.exec(text)?.[1];
  expect(token).toBeTruthy();

  await page.goto(`/definir-senha?token=${token}`);
  await page.getByLabel("Nova senha (mínimo 6 caracteres)").fill(password);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByText("Senha salva. Você já pode entrar.")).toBeVisible();

  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(to);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: /Módulo 01/ })).toBeVisible();
});
