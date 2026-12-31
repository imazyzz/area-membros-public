import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";
import { nextEmail, PAID_AT, purchase, seedCommerce } from "./commerce-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");

const { processInternalEvent, normalizeEmail } = await import("@/server/commerce");
const { sentEmails } = await import("@/server/email/send");
const { getAuth } = await import("@/server/auth");

let cat: Awaited<ReturnType<typeof seedCommerce>>;
let queued: (() => Promise<void>)[] = [];
const after = (fn: () => Promise<void>) => void queued.push(fn);
const flush = async () => {
  const fns = queued;
  queued = [];
  for (const fn of fns) await fn();
};

const userBy = async (email: string) => (await t.db.select().from(s.user).where(eq(s.user.email, email)))[0];
const entsOf = (userId: string) => t.db.select().from(s.entitlements).where(eq(s.entitlements.userId, userId));

beforeAll(async () => {
  t = await createTestDb();
  cat = await seedCommerce(t.db);
});
afterAll(() => t.close());
beforeEach(() => {
  sentEmails.length = 0;
  queued = [];
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail(" Joao@Example.test ")).toBe("joao@example.test");
  });
});

describe("purchase_approved", () => {
  it("unknown offer: error and nothing created", async () => {
    const email = nextEmail();
    const r = await processInternalEvent(purchase({ email, externalOfferId: "xyz" }), { after });
    expect(r).toEqual({ status: "error", error: "unknown_offer:cakto:xyz" });
    expect(await userBy(email)).toBeUndefined();
    expect(queued).toHaveLength(0);
  });

  it("first purchase: creates user, webhook entitlement and a welcome e-mail after commit", async () => {
    const email = nextEmail();
    const e = purchase({ email: `  ${email.toUpperCase()} ` });
    expect(await processInternalEvent(e, { after })).toEqual({ status: "ok" });
    const u = await userBy(email);
    expect(u).toMatchObject({ locale: "es", name: "Ana Souza", emailVerified: false, role: "member" });
    expect(await entsOf(u!.id)).toEqual([
      expect.objectContaining({
        offerableId: cat.mainId, source: "webhook", status: "active", gateway: "cakto",
        transactionRef: e.transactionRef, startedAt: PAID_AT,
      }),
    ]);
    expect(sentEmails).toHaveLength(0); // scheduled, not sent inside the event
    await flush();
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.to).toBe(email);
    const link = new URL(/https:\/\/\S+token=\S+/.exec(sentEmails[0]?.text ?? "")?.[0] ?? "");
    expect(link.origin + link.pathname).toBe("https://app.example.test/definir-senha");
    // Full path: no credential account yet; resetPassword creates it and sign-in works.
    await getAuth().api.resetPassword({ body: { newPassword: "senha-forte-de-teste-123", token: link.searchParams.get("token")! } });
    const res = await getAuth().api.signInEmail({ body: { email, password: "senha-forte-de-teste-123" } });
    expect(res.user.id).toBe(u!.id);
  });

  it("name falls back to the e-mail local part", async () => {
    const email = nextEmail();
    await processInternalEvent(purchase({ email, customer: { email, name: "  " } }), { after });
    expect((await userBy(email))?.name).toBe(email.split("@")[0]);
  });

  it("same event twice: one entitlement, one e-mail", async () => {
    const email = nextEmail();
    const e = purchase({ email });
    await processInternalEvent(e, { after });
    await processInternalEvent(e, { after });
    const u = await userBy(email);
    expect(await entsOf(u!.id)).toHaveLength(1);
    expect(queued).toHaveLength(1);
  });

  it("existing user with different case/spaces: same user, new_content e-mail, locale kept", async () => {
    await processInternalEvent(purchase({ email: "ana@example.test", externalOfferId: "o-bump" }), { after });
    await flush();
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    sentEmails.length = 0;
    const r = await processInternalEvent(purchase({ email: " Ana@Example.test ", externalOfferId: "o-main" }), { after });
    expect(r).toEqual({ status: "ok" });
    const users = await t.db.select().from(s.user).where(eq(s.user.email, "ana@example.test"));
    expect(users).toHaveLength(1);
    expect(users[0]?.locale).toBe("pt-BR");
    expect(await entsOf(users[0]!.id)).toHaveLength(2);
    await flush();
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({ to: "ana@example.test", subject: "Há conteúdo novo para você" });
    expect(sentEmails[0]?.text).toContain("https://app.example.test/");
  });

  it("e-mail failure never fails the event", async () => {
    await processInternalEvent(purchase({ email: "falha@example.test" }), { after });
    await flush();
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1)); // welcome sends in the background
    vi.stubEnv("EMAIL_FROM", ""); // new_content send throws (no product emailFrom)
    const r = await processInternalEvent(purchase({ email: "falha@example.test", externalOfferId: "o-solo" }), { after });
    expect(r).toEqual({ status: "ok" });
    await expect(flush()).resolves.toBeUndefined();
    vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");
  });

  it("without deps.after the e-mail still goes out", async () => {
    const email = nextEmail();
    await processInternalEvent(purchase({ email }));
    await vi.waitFor(() => expect(sentEmails.map((m) => m.to)).toContain(email));
  });

  it("product without hosts: welcome still goes out from the BETTER_AUTH_URL host", async () => {
    await t.db.update(s.products).set({ hosts: [] }).where(eq(s.products.id, cat.productId));
    try {
      const email = nextEmail();
      await processInternalEvent(purchase({ email }), { after });
      await flush();
      await vi.waitFor(() => expect(sentEmails.map((m) => m.to)).toContain(email));
      expect(sentEmails[0]?.text).toContain("https://membros.example.test/definir-senha?token=");
    } finally {
      await t.db.update(s.products).set({ hosts: ["app.example.test"] }).where(eq(s.products.id, cat.productId));
    }
  });

  it("with subscription: upserts subscriptions by externalId", async () => {
    const email = nextEmail();
    const next = new Date("2026-12-01T12:00:00Z");
    const e = purchase({ email, externalOfferId: "o-sub", subscription: { externalId: "sub-1", nextChargeAt: next } });
    await processInternalEvent(e, { after });
    const u = await userBy(email);
    const [row] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.externalId, "sub-1"));
    expect(row).toMatchObject({
      userId: u!.id, offerableId: cat.sub, gateway: "cakto", status: "active",
      amountCents: 9700, currency: "BRL", startedAt: PAID_AT, nextChargeAt: next,
    });
    await processInternalEvent({ ...e, transactionRef: "tx-renew", amountCents: 4700 }, { after });
    const rows = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.externalId, "sub-1"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountCents: 4700, startedAt: PAID_AT });
  });
});
