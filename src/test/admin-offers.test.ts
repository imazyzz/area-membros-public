import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { seedCommerce } from "./commerce-fixtures";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("CAKTO_WEBHOOK_SECRET", "test-cakto-secret");
vi.stubEnv("CAKTO_CLIENT_ID", "client-id");
vi.stubEnv("CAKTO_CLIENT_SECRET", "client-secret");

const { getAuth } = await import("@/server/auth");
const offers = await import("@/server/admin/offers");
const { runWebhookTest } = await import("@/server/admin/webhook-test");
const { caktoListOffers, resetCaktoTokenCache } = await import("@/server/gateways/cakto/api");
const { POST } = await import("@/app/api/webhooks/[gateway]/route");

const PASSWORD = "senha-forte-de-teste-123";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
let n = 0;
let fx: Awaited<ReturnType<typeof seedCommerce>>;
let otherProductId: string;

async function signedIn(admin: boolean) {
  const id = `of${++n}`;
  const email = `ofertas${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `O${n}`, email, ...(admin ? { role: "admin" } : {}) });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `ofa${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  if (admin) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
  return email;
}

beforeAll(async () => {
  t = await createTestDb();
  fx = await seedCommerce(t.db);
  const [other] = await t.db.insert(s.products).values({ slug: "outro", name: "Outro", hosts: [], theme: DEFAULT_THEME }).returning();
  otherProductId = other!.id;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

describe("offers admin", () => {
  it("is 404 for a member", async () => {
    await signedIn(false);
    await expect(offers.createOfferable({ productId: fx.productId, name: "X", kind: "main", dependsOnOfferableId: null, grantsMonthly: false }))
      .rejects.toMatchObject(NOT_FOUND);
  });

  it("creates offerables with unique slugs and refuses a dependency from another product", async () => {
    await signedIn(true);
    const input = { productId: otherProductId, name: "Módulo do Mês", kind: "main" as const, dependsOnOfferableId: null, grantsMonthly: false };
    const a = await offers.createOfferable(input);
    const b = await offers.createOfferable(input);
    const rows = await t.db.select().from(s.offerables).where(eq(s.offerables.productId, otherProductId));
    expect(rows.map((r) => r.slug).sort()).toEqual(["modulo-do-mes", "modulo-do-mes-2"]);
    expect("id" in a && "id" in b).toBe(true);
    expect(await offers.createOfferable({ ...input, dependsOnOfferableId: fx.mainId })).toEqual({ error: "admin.invalidInput" });
  });

  it("links, refuses an offer id taken by another item, updates and unlinks", async () => {
    await signedIn(true);
    const link = { offerableId: fx.solo, externalOfferId: "novaOferta", locale: "pt-BR", checkoutUrl: "https://pay.cakto.com.br/novaOferta" };
    expect(await offers.linkGatewayOffer(link)).toEqual({ ok: true });
    expect(await offers.linkGatewayOffer({ ...link, offerableId: fx.bump })).toEqual({ error: "offers.taken" });
    expect(await offers.linkGatewayOffer({ ...link, locale: "es" })).toEqual({ ok: true });
    expect(await offers.linkGatewayOffer({ ...link, checkoutUrl: "http://x.test" })).toEqual({ error: "invalid_input" });
    const [row] = await t.db.select().from(s.gatewayOffers).where(eq(s.gatewayOffers.externalOfferId, "novaOferta"));
    expect(row).toMatchObject({ offerableId: fx.solo, locale: "es" });
    expect(await offers.unlinkGatewayOffer({ externalOfferId: "novaOferta" })).toEqual({ ok: true });
    expect(await t.db.select().from(s.gatewayOffers).where(eq(s.gatewayOffers.externalOfferId, "novaOferta"))).toHaveLength(0);
  });

  it("deletes only an offerable nobody bought or depends on", async () => {
    await signedIn(true);
    expect(await offers.deleteOfferable({ offerableId: fx.mainId })).toEqual({ error: "offers.inUse" });
    const created = await offers.createOfferable({ productId: fx.productId, name: "Vazio", kind: "upsell", dependsOnOfferableId: null, grantsMonthly: false });
    expect(await offers.deleteOfferable({ offerableId: (created as { id: string }).id })).toEqual({ ok: true });
  });
});

describe("cakto offer list", () => {
  it("reads every page, drops deleted offers and names the product", async () => {
    resetCaktoTokenCache();
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/token/")) return json({ access_token: "tok", expires_in: 3600 });
      if (url.includes("/products/")) return json({ next: null, results: [{ id: "p1", name: "Produto Base" }] });
      if (url.includes("page=1")) return json({ next: "x", results: [{ id: "a", name: "Principal", price: 27, product: "p1", currency: "BRL", status: "active" }] });
      return json({ next: null, results: [{ id: "b", name: "Velha", price: 1, product: "p1", status: "deleted" }, { bad: true }] });
    }));
    expect(await caktoListOffers()).toEqual([{ id: "a", name: "Principal", price: 27, currency: "BRL", type: "unique", productName: "Produto Base" }]);
  });
});

describe("webhook test", () => {
  // Our own endpoint, called in-process.
  const route = async (url: string | URL, init?: RequestInit) =>
    String(url).startsWith("https://membros.example.test/api/webhooks/cakto")
      ? POST(new Request(url, init), { params: Promise.resolve({ gateway: "cakto" }) })
      : new Response(null, { status: 500 });

  it("passes every step for a one-time offer and for a subscription", async () => {
    vi.stubGlobal("fetch", vi.fn(route));
    const email = await signedIn(true);
    const main = await runWebhookTest({ externalOfferId: "o-solo" });
    expect(main).toMatchObject({ ok: true, email: email.replace("@", "+cakto-teste@") });
    const steps = (main as { steps: { step: string; ok: boolean }[] }).steps;
    expect(steps.filter((x) => !x.ok)).toEqual([]);
    expect(steps.map((x) => x.step)).toContain("webhookTest.chargeback");

    // A second run starts from a fresh buyer (the blocked one is deleted).
    const sub = await runWebhookTest({ externalOfferId: "o-sub" });
    const subSteps = (sub as { steps: { step: string; ok: boolean }[] }).steps;
    expect(subSteps.filter((x) => !x.ok)).toEqual([]);
    expect(subSteps.map((x) => x.step)).toEqual(expect.arrayContaining(["webhookTest.late", "webhookTest.renewed", "webhookTest.canceled"]));
  });

  it("reports an unlinked offer", async () => {
    await signedIn(true);
    expect(await runWebhookTest({ externalOfferId: "nao-existe" })).toEqual({ error: "webhookTest.notLinked" });
  });
});
