import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));

vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("R2_ACCOUNT_ID", "acct");
vi.stubEnv("R2_BRAND_ACCESS_KEY_ID", "key");
vi.stubEnv("R2_BRAND_SECRET_ACCESS_KEY", "secret");
vi.stubEnv("R2_BRAND_BUCKET", "bucket");

const { getAuth } = await import("@/server/auth");
const { serveMemberFile } = await import("@/server/files");
const { GET } = await import("@/app/api/files/[itemId]/route");
const { revokeEntitlement } = await import("@/server/commerce");

const PASSWORD = "senha-forte-de-teste-123";
const ids = {} as Record<string, string>;
let n = 0;

async function createMember(locale: "pt-BR" | "es", withEntitlement: boolean) {
  const id = `u${++n}`;
  const email = `pessoa${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `P${n}`, email, locale });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `a${n}`, accountId: id, providerId: "credential", userId: id, password });
  if (withEntitlement) {
    await t.db.insert(s.entitlements).values({
      userId: id, offerableId: ids.main!, source: "webhook", startedAt: new Date(), transactionRef: `t${n}`,
    });
  }
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
  const [p] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
  const [main] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
  const mods = await t.db.insert(s.modules).values([
    { productId: p!.id, slug: "a", position: 1, title: { "pt-BR": "A" }, description: { "pt-BR": "da" }, kind: "standard" },
    { productId: p!.id, slug: "c", position: 2, title: { "pt-BR": "C" }, description: { "pt-BR": "dc" }, kind: "bonus", dripDays: 8 },
  ]).returning();
  const [a, c] = [mods[0]!.id, mods[1]!.id];
  await t.db.insert(s.offerableModules).values([{ offerableId: main!.id, moduleId: a }, { offerableId: main!.id, moduleId: c }]);
  const items = await t.db.insert(s.contentItems).values([
    { moduleId: a, position: 1, type: "pdf", title: { "pt-BR": "Guia" } },
    { moduleId: c, position: 1, type: "pdf", title: { "pt-BR": "Bonus" } },
    { moduleId: a, position: 2, type: "xlsx", title: { "pt-BR": "Custos" } },
  ]).returning();
  await t.db.insert(s.contentFiles).values([
    { itemId: items[0]!.id, locale: "pt-BR", r2Key: "guia-pt.pdf" },
    { itemId: items[1]!.id, locale: "pt-BR", r2Key: "bonus-pt.pdf" },
    { itemId: items[2]!.id, locale: "pt-BR", r2Key: "custos.xlsx" },
  ]);
  Object.assign(ids, { main: main!.id, guia: items[0]!.id, bonus: items[1]!.id, sheet: items[2]!.id });
});
afterAll(() => t.close());
beforeEach(() => {
  requestHeaders.current = new Headers();
});

const call = (itemId: string) => GET(new Request("https://x.test"), { params: Promise.resolve({ itemId }) });

describe("GET /api/files/[itemId]", () => {
  it("no session -> 404", async () => {
    const res = await call(ids.guia!);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("member without entitlement -> 404", async () => {
    await createMember("pt-BR", false);
    expect((await call(ids.guia!)).status).toBe(404);
  });

  it("entitled -> 302 to a 300s signed URL, no-store; revoked -> 404", async () => {
    const uid = await createMember("pt-BR", true);
    const res = await call(ids.guia!);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("X-Amz-Expires=300");
    expect(res.headers.get("location")).toContain("response-content-type=application%2Fpdf");
    expect(res.headers.get("location")).toContain("response-content-disposition=inline");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const [ent] = await t.db.select().from(s.entitlements).where(eq(s.entitlements.userId, uid));
    await revokeEntitlement({ actorId: uid, entitlementId: ent!.id, reason: "teste" });
    expect((await call(ids.guia!)).status).toBe(404);
  });

  it("es member on a pt-BR-only item -> 404", async () => {
    await createMember("es", true);
    expect((await call(ids.guia!)).status).toBe(404);
  });

  it("Bonus before day 8 -> 404, after -> 302", async () => {
    await createMember("pt-BR", true);
    expect((await call(ids.bonus!)).status).toBe(404);
    const later = new Date(Date.now() + 9 * 86_400_000);
    expect((await serveMemberFile(ids.bonus!, later)).status).toBe(302);
  });

  it("downloads XLSX as an attachment only with access", async () => {
    expect((await call(ids.sheet!)).status).toBe(404);
    await createMember("pt-BR", false);
    expect((await call(ids.sheet!)).status).toBe(404);
    await createMember("pt-BR", true);
    const res = await call(ids.sheet!);
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get("location")!);
    expect(url.searchParams.get("response-content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(url.searchParams.get("response-content-disposition")).toBe("attachment");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("invalid uuid -> 404", async () => {
    await createMember("pt-BR", true);
    expect((await call("not-a-uuid")).status).toBe(404);
  });
});
