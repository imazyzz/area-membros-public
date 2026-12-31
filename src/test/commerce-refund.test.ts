import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";
import { nextEmail, purchase, seedCommerce } from "./commerce-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");
vi.stubEnv("CAKTO_CLIENT_ID", "cid");
vi.stubEnv("CAKTO_CLIENT_SECRET", "csecret");

const { processInternalEvent } = await import("@/server/commerce");
const { getAuth } = await import("@/server/auth");

const after = () => {}; // e-mails are covered in commerce-purchase.test.ts

async function buy(email: string, externalOfferId: string, transactionRef: string, subId?: string) {
  const subscription = subId ? { externalId: subId, nextChargeAt: null } : undefined;
  expect(await processInternalEvent(purchase({ email, externalOfferId, transactionRef, subscription }), { after })).toEqual({ status: "ok" });
  return (await t.db.select().from(s.user).where(eq(s.user.email, email)))[0]!.id;
}
const ents = async (userId: string) =>
  Object.fromEntries(
    (await t.db.select().from(s.entitlements).where(eq(s.entitlements.userId, userId))).map((r) => [r.transactionRef, r]),
  );
const subOf = async (externalId: string) =>
  (await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.externalId, externalId)))[0];
const refund = (transactionRef: string, email: string, type: "refunded" | "chargeback" = "refunded") =>
  processInternalEvent({ type, gateway: "cakto", transactionRef, externalOfferId: "o-main", customerEmail: email }, { after });

beforeAll(async () => {
  t = await createTestDb();
  await seedCommerce(t.db);
});
afterAll(() => t.close());

describe("refunded", () => {
  it("refund of a bump revokes only that transaction", async () => {
    const email = nextEmail();
    const uid = await buy(email, "o-main", "r1-main");
    await buy(email, "o-bump", "r1-bump");
    expect(await refund("r1-bump", email)).toEqual({ status: "ok" });
    const e = await ents(uid);
    expect(e["r1-bump"]).toMatchObject({ status: "revoked", revokeReason: "refund:r1-bump" });
    expect(e["r1-bump"]?.revokedAt).toBeInstanceOf(Date);
    expect(e["r1-main"]?.status).toBe("active");
  });

  it("refund of the main revokes dependents (bump arrived before main) and refunds the dependent subscription", async () => {
    const email = nextEmail();
    const uid = await buy(email, "o-bump", "r2-bump"); // out of order: bump first
    await buy(email, "o-main", "r2-main");
    await buy(email, "o-sub", "r2-sub", "sub-r2");
    await buy(email, "o-solo", "r2-solo");
    expect(await refund("r2-main", email)).toEqual({ status: "ok" });
    const e = await ents(uid);
    expect(e["r2-main"]).toMatchObject({ status: "revoked", revokeReason: "refund:r2-main" });
    expect(e["r2-bump"]).toMatchObject({ status: "revoked", revokeReason: "refund:r2-main" });
    expect(e["r2-sub"]?.status).toBe("revoked");
    expect(e["r2-solo"]?.status).toBe("active");
    expect((await subOf("sub-r2"))?.status).toBe("refunded");
  });

  it("refund of a subscription transaction refunds its subscription", async () => {
    const email = nextEmail();
    const uid = await buy(email, "o-sub", "r3-sub", "sub-r3");
    expect(await refund("r3-sub", email)).toEqual({ status: "ok" });
    expect((await ents(uid))["r3-sub"]?.status).toBe("revoked");
    expect((await subOf("sub-r3"))?.status).toBe("refunded");
  });

  it("unknown transactionRef is an error", async () => {
    expect(await refund("nope", nextEmail())).toEqual({ status: "error", error: "unknown_transaction:nope" });
  });
});

describe("replay after refund", () => {
  it("replaying the purchase keeps the subscription refunded and the entitlement revoked", async () => {
    const email = nextEmail();
    const uid = await buy(email, "o-sub", "p1-sub", "sub-p1");
    await refund("p1-sub", email);
    await buy(email, "o-sub", "p1-sub", "sub-p1");
    expect((await subOf("sub-p1"))?.status).toBe("refunded");
    expect((await ents(uid))["p1-sub"]?.status).toBe("revoked");
  });
});

describe("chargeback", () => {
  it("blocks the user, revokes everything, refunds subscriptions, deletes sessions, sign-in refused", async () => {
    const email = nextEmail();
    const uid = await buy(email, "o-main", "c1-main");
    await buy(email, "o-solo", "c1-solo");
    await buy(email, "o-sub", "c1-sub", "sub-c1");
    const password = await (await getAuth().$context).password.hash("senha-forte-de-teste-123");
    await t.db.insert(s.account).values({ id: `acc-${uid}`, accountId: uid, providerId: "credential", userId: uid, password });
    await getAuth().api.signInEmail({ body: { email, password: "senha-forte-de-teste-123" } });
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, uid))).toHaveLength(1);

    expect(await refund("c1-main", ` ${email.toUpperCase()}`, "chargeback")).toEqual({ status: "ok" });

    const [u] = await t.db.select().from(s.user).where(eq(s.user.id, uid));
    expect(u?.blockedAt).toBeInstanceOf(Date);
    expect(u?.blockedReason).toBe("chargeback:c1-main");
    const e = await ents(uid);
    for (const ref of ["c1-main", "c1-solo", "c1-sub"]) {
      expect(e[ref]).toMatchObject({ status: "revoked", revokeReason: "chargeback:c1-main" });
    }
    expect((await subOf("sub-c1"))?.status).toBe("refunded");
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, uid))).toHaveLength(0);
    await expect(
      getAuth().api.signInEmail({ body: { email, password: "senha-forte-de-teste-123" } }),
    ).rejects.toMatchObject({ body: { code: "ACCOUNT_BLOCKED" } });
  });

  it("keeps an already canceled subscription canceled", async () => {
    const email = nextEmail();
    await buy(email, "o-sub", "c2-sub", "sub-c2");
    await t.db.update(s.subscriptions).set({ status: "canceled" }).where(eq(s.subscriptions.externalId, "sub-c2"));
    await refund("c2-sub", email, "chargeback");
    expect((await subOf("sub-c2"))?.status).toBe("canceled");
  });

  it("blocks the transaction owner, not the account matching customerEmail", async () => {
    const a = await buy(nextEmail(), "o-main", "c3-main");
    const emailB = nextEmail();
    const b = await buy(emailB, "o-main", "c3-other");
    expect(await refund("c3-main", emailB, "chargeback")).toEqual({ status: "ok" });
    const blocked = async (id: string) => (await t.db.select().from(s.user).where(eq(s.user.id, id)))[0]?.blockedAt;
    expect(await blocked(a)).toBeInstanceOf(Date);
    expect(await blocked(b)).toBeNull();
    expect((await ents(b))["c3-other"]?.status).toBe("active");
  });

  it("unknown transactionRef is an error", async () => {
    expect(await refund("nope", nextEmail(), "chargeback")).toEqual({ status: "error", error: "unknown_transaction:nope" });
  });
});

describe("refunded subscription at the gateway", () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetchMock = vi.fn(async (url: string) => (String(url).endsWith("/token/") ? json(200, { access_token: "tok", expires_in: 36000 }) : json(200, {})));
  const cancelUrls = () => fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/subscriptions/"));
  async function reverse(transactionRef: string, email: string, type: "refunded" | "chargeback") {
    const tasks: (() => Promise<void>)[] = [];
    const r = await processInternalEvent({ type, gateway: "cakto", transactionRef, externalOfferId: "o-main", customerEmail: email }, { after: (fn) => tasks.push(fn) });
    expect(fetchMock).not.toHaveBeenCalled(); // only after commit
    await Promise.all(tasks.map((fn) => fn()));
    return r;
  }

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("refund cascade cancels the dependent subscription at Cakto", async () => {
    const email = nextEmail();
    await buy(email, "o-main", "g1-main");
    await buy(email, "o-sub", "g1-sub", "sub-g1");
    expect(await reverse("g1-main", email, "refunded")).toEqual({ status: "ok" });
    expect(cancelUrls()).toEqual(["https://api.cakto.com.br/public_api/subscriptions/sub-g1/cancel/"]);
  });

  it("chargeback cancels live subscriptions at Cakto, not already canceled ones", async () => {
    const email = nextEmail();
    await buy(email, "o-main", "g2-main");
    await buy(email, "o-sub", "g2-sub", "sub-g2");
    await buy(email, "o-sub", "g2-sub-old", "sub-g2-old");
    await t.db.update(s.subscriptions).set({ status: "canceled" }).where(eq(s.subscriptions.externalId, "sub-g2-old"));
    expect(await reverse("g2-main", email, "chargeback")).toEqual({ status: "ok" });
    expect(cancelUrls()).toEqual(["https://api.cakto.com.br/public_api/subscriptions/sub-g2/cancel/"]);
  });

  it("a later renewal on the refunded subscription is an error; the cancel echo is ok", async () => {
    const email = nextEmail();
    await buy(email, "o-sub", "g3-sub", "sub-g3");
    await reverse("g3-sub", email, "refunded");
    const ev = (type: "subscription_renewed" | "subscription_past_due" | "subscription_canceled") =>
      processInternalEvent({ type, gateway: "cakto", subscriptionExternalId: "sub-g3", at: new Date(), nextChargeAt: null }, { after });
    expect(await ev("subscription_renewed")).toEqual({ status: "error", error: "subscription_refunded" });
    expect(await ev("subscription_past_due")).toEqual({ status: "error", error: "subscription_refunded" });
    expect(await ev("subscription_canceled")).toEqual({ status: "ok" });
    expect((await subOf("sub-g3"))?.status).toBe("refunded");
  });
});
