import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");

const { getAuth } = await import("@/server/auth");
const people = await import("@/server/admin/people");
const { searchPeople, getPerson } = await import("@/server/admin/people-read");
const { getMemberCatalog } = await import("@/server/access");
const { sentEmails } = await import("@/server/email/send");

const PASSWORD = "senha-forte-de-teste-123";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
let n = 0;

async function signedIn(extra: Partial<typeof s.user.$inferInsert> = {}, twoFactor = false) {
  const id = `p${++n}`;
  const email = `pessoa-adm${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `Pessoa ${n}`, email, ...extra });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `pa${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  if (twoFactor) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
  return { id, email };
}
const asAdmin = () => signedIn({ role: "admin" }, true);

let productId: string;
let mainId: string;
const bonusSlug = "bonus";
const count = async (table: typeof s.auditLog | typeof s.entitlements | typeof s.user) => (await t.db.select().from(table)).length;

beforeAll(async () => {
  t = await createTestDb();
  const [p] = await t.db.insert(s.products).values({ slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME }).returning();
  productId = p!.id;
  const [main] = await t.db.insert(s.offerables).values({ productId, slug: "trilha", name: "Trilha", kind: "main" }).returning();
  mainId = main!.id;
  const [bonus] = await t.db
    .insert(s.modules)
    .values({ productId, slug: bonusSlug, position: 1, title: { "pt-BR": "Material extra" }, description: { "pt-BR": "" }, kind: "bonus", dripDays: 8 })
    .returning();
  await t.db.insert(s.offerableModules).values({ offerableId: mainId, moduleId: bonus!.id });
});
afterAll(() => t.close());
beforeEach(() => {
  requestHeaders.current = new Headers();
  sentEmails.length = 0;
});

describe("every action is admin-only", () => {
  const uuid = "00000000-0000-4000-8000-000000000001";
  const calls: [string, () => Promise<unknown>][] = [
    ["createPerson", () => people.createPerson({ email: "x@example.test", name: "X", locale: "pt-BR", offerableIds: [mainId] })],
    ["grantAccess", () => people.grantAccess({ userId: "u", offerableIds: [mainId], moduleIds: [] })],
    ["revokeAccess", () => people.revokeAccess({ entitlementId: uuid, reason: "motivo" })],
    ["setLocale", () => people.setLocale({ userId: "u", locale: "es" })],
    ["resendAccessEmail", () => people.resendAccessEmail({ userId: "u" })],
    ["unblockUser", () => people.unblockUser({ userId: "u" })],
  ];
  it.each(calls)("%s as member: 404 and nothing written", async (_name, call) => {
    await signedIn();
    const before = [await count(s.auditLog), await count(s.entitlements), await count(s.user)];
    await expect(call()).rejects.toMatchObject(NOT_FOUND);
    expect([await count(s.auditLog), await count(s.entitlements), await count(s.user)]).toEqual(before);
    expect(sentEmails).toHaveLength(0);
  });
});

describe("createPerson", () => {
  it("existing e-mail (any case/spacing) -> person.exists", async () => {
    const { email } = await asAdmin();
    const r = await people.createPerson({ email: ` ${email.toUpperCase()} `, name: "X", locale: "pt-BR", offerableIds: [mainId] });
    expect(r).toEqual({ error: "person.exists" });
  });

  it("unknown offerable -> person.notFound, no user", async () => {
    await asAdmin();
    const before = await count(s.user);
    const r = await people.createPerson({ email: "novo-x@example.test", name: "X", locale: "pt-BR", offerableIds: ["00000000-0000-4000-8000-000000000009"] });
    expect(r).toEqual({ error: "person.notFound" });
    expect(await count(s.user)).toBe(before);
  });

  it("startedAt 2026-10-01 opens the Bonus on 2026-11-04; welcome e-mail goes out", async () => {
    const admin = await asAdmin();
    const r = await people.createPerson({ email: "Antigo@Example.test", name: "Antigo", locale: "es", offerableIds: [mainId], startedAt: "2026-10-01" });
    expect(r).toMatchObject({ ok: true });
    const [u] = await t.db.select().from(s.user).where(eq(s.user.email, "antigo@example.test"));
    expect(u).toMatchObject({ locale: "es", name: "Antigo" });
    const catalog = await getMemberCatalog(u!.id, productId, "pt-BR", new Date("2026-11-04T12:00:00Z"));
    expect(catalog.find((m) => m.slug === bonusSlug)?.access.state).toBe("open");
    const early = await getMemberCatalog(u!.id, productId, "pt-BR", new Date("2026-10-05T12:00:00Z"));
    expect(early.find((m) => m.slug === bonusSlug)?.access.state).toBe("drip");
    const audits = await t.db.select().from(s.auditLog).where(eq(s.auditLog.targetUserId, u!.id));
    expect(audits.map((a) => a.action).sort()).toEqual(["create_person", "grant"]);
    expect(audits.every((a) => a.actorId === admin.id)).toBe(true);
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.to).toBe("antigo@example.test");
    expect(sentEmails[0]?.text).toContain("/definir-senha?token=");
  });

  it("invalid input (bad date, empty offerables)", async () => {
    await asAdmin();
    const base = { email: "z@example.test", name: "Z", locale: "pt-BR", offerableIds: [mainId] };
    expect(await people.createPerson({ ...base, startedAt: "01/10/2026" })).toEqual({ error: "invalid_input" });
    expect(await people.createPerson({ ...base, offerableIds: [] })).toEqual({ error: "invalid_input" });
    expect(await people.createPerson({ ...base, locale: "fr" })).toEqual({ error: "invalid_input" });
  });
});

describe("grant / revoke / locale / resend / unblock", () => {
  it("revokeAccess: short reason -> invalid_input; valid reason revokes and audits", async () => {
    await asAdmin();
    const target = await t.db.insert(s.user).values({ id: "tg1", name: "Alvo", email: "alvo1@example.test" }).returning();
    expect(await people.grantAccess({ userId: "tg1", offerableIds: [mainId], moduleIds: [] })).toEqual({ ok: true });
    const [ent] = await t.db.select().from(s.entitlements).where(eq(s.entitlements.userId, target[0]!.id));
    expect(await people.revokeAccess({ entitlementId: ent!.id, reason: "ab" })).toEqual({ error: "invalid_input" });
    expect(await people.revokeAccess({ entitlementId: ent!.id, reason: "x".repeat(201) })).toEqual({ error: "invalid_input" });
    expect((await t.db.select().from(s.entitlements).where(eq(s.entitlements.id, ent!.id)))[0]?.status).toBe("active");
    expect(await people.revokeAccess({ entitlementId: ent!.id, reason: "pedido do cliente" })).toEqual({ ok: true });
    expect((await t.db.select().from(s.entitlements).where(eq(s.entitlements.id, ent!.id)))[0]).toMatchObject({ status: "revoked", revokeReason: "pedido do cliente" });
  });

  it("grantAccess: unknown ids -> person.notFound", async () => {
    await asAdmin();
    await t.db.insert(s.user).values({ id: "tg2", name: "Alvo", email: "alvo2@example.test" });
    expect(await people.grantAccess({ userId: "tg2", offerableIds: ["00000000-0000-4000-8000-000000000009"], moduleIds: [] })).toEqual({ error: "person.notFound" });
    expect(await people.grantAccess({ userId: "nope", offerableIds: [mainId], moduleIds: [] })).toEqual({ error: "person.notFound" });
  });

  it("setLocale audits { from, to }; invalid locale rejected", async () => {
    await asAdmin();
    await t.db.insert(s.user).values({ id: "tg3", name: "Alvo", email: "alvo3@example.test" });
    expect(await people.setLocale({ userId: "tg3", locale: "fr" })).toEqual({ error: "invalid_input" });
    expect(await people.setLocale({ userId: "tg3", locale: "en" })).toEqual({ ok: true });
    expect((await t.db.select().from(s.user).where(eq(s.user.id, "tg3")))[0]?.locale).toBe("en");
    const [a] = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "set_locale"));
    expect(a).toMatchObject({ targetUserId: "tg3", details: { from: "pt-BR", to: "en" } });
  });

  it("resendAccessEmail: welcome without credential, reset with one", async () => {
    const admin = await asAdmin();
    await t.db.insert(s.user).values({ id: "tg4", name: "Sem senha", email: "alvo4@example.test" });
    expect(await people.resendAccessEmail({ userId: "tg4" })).toEqual({ ok: true });
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.text).toContain("/definir-senha?token=");
    sentEmails.length = 0;
    expect(await people.resendAccessEmail({ userId: admin.id })).toEqual({ ok: true });
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.text).toContain("/redefinir-senha?token=");
    const kinds = (await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "resend_access_email"))).map((a) => a.details);
    expect(kinds).toEqual([{ kind: "welcome" }, { kind: "reset" }]);
  });

  it("unblockUser clears the block, audits previousReason, and signInEmail works again", async () => {
    const victim = await signedIn();
    await t.db.update(s.user).set({ blockedAt: new Date(), blockedReason: "chargeback" }).where(eq(s.user.id, victim.id));
    await expect(getAuth().api.signInEmail({ body: { email: victim.email, password: PASSWORD } })).rejects.toMatchObject({ body: { code: "ACCOUNT_BLOCKED" } });
    const admin = await asAdmin();
    expect(await people.unblockUser({ userId: victim.id })).toEqual({ ok: true });
    expect((await getAuth().api.signInEmail({ body: { email: victim.email, password: PASSWORD } })).user.id).toBe(victim.id);
    const [a] = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "unblock"));
    expect(a).toMatchObject({ actorId: admin.id, targetUserId: victim.id, details: { previousReason: "chargeback" } });
  });
});

describe("reads", () => {
  it("search: empty lists newest, min 2 chars, escapes % _ \\, limit 50", async () => {
    await t.db.insert(s.user).values([
      { id: "sr1", name: "Maria 100%", email: "maria.pct@example.test" },
      { id: "sr2", name: "João_Silva", email: "joao.us@example.test" },
      { id: "sr3", name: "Outro", email: "outro.srch@example.test" },
    ]);
    expect((await searchPeople("")).map((p) => p.id)).toEqual(expect.arrayContaining(["sr1", "sr2", "sr3"]));
    expect(await searchPeople("m")).toEqual([]);
    expect((await searchPeople("%%")).length).toBe(0);
    expect((await searchPeople("100%")).map((p) => p.id)).toEqual(["sr1"]);
    expect((await searchPeople("o_s")).map((p) => p.id)).toEqual(["sr2"]);
    expect((await searchPeople("\\")).length).toBe(0);
    expect((await searchPeople("  OUTRO.SRCH ")).map((p) => p.id)).toEqual(["sr3"]);
  });

  it("getPerson: entitlements, webhook events matched by customer e-mail", async () => {
    await t.db.insert(s.user).values({ id: "gp1", name: "Gp", email: "gp_1@example.test" });
    await t.db.insert(s.webhookEvents).values([
      { gateway: "cakto", externalId: "w-gp1", eventType: "purchase_approved", payload: { data: { customer: { email: "GP_1@example.test" } } } },
      { gateway: "cakto", externalId: "w-gp2", eventType: "purchase_approved", payload: { data: { customer: { email: "gpx1@example.test" } } } },
    ]);
    const d = await getPerson("gp1");
    expect(d?.webhookEvents.map((w) => w.eventType)).toEqual(["purchase_approved"]);
    expect(d?.webhookEvents).toHaveLength(1);
    expect(await getPerson("missing")).toBeNull();
  });
});
