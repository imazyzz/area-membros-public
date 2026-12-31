import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const sendNotification = vi.fn(async () => ({ statusCode: 201, body: "", headers: {} }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("web-push", async (orig) => {
  const real = await orig<{ default: object }>();
  return { ...real, default: { ...real.default, sendNotification } };
});
vi.stubEnv("VAPID_PUBLIC_KEY", "B".repeat(87));
vi.stubEnv("VAPID_PRIVATE_KEY", "a".repeat(43));
vi.stubEnv("VAPID_SUBJECT", "mailto:suporte@example.test");

const { notifyOpenedBonuses } = await import("@/server/bonus-push");
const { GET } = await import("@/app/api/cron/bonus-push/route");

const DAY = 86_400_000;
const now = new Date("2026-11-05T12:00:00Z");
const ids = {} as Record<string, string>;
let txn = 0;

async function member(id: string, startedDaysAgo: number, opts: { device?: boolean; direct?: boolean } = {}) {
  await t.db.insert(s.user).values({ id, name: id, email: `${id}@example.test` });
  await t.db.insert(s.entitlements).values({
    userId: id, offerableId: ids.main!, source: "webhook", startedAt: new Date(now.getTime() - startedDaysAgo * DAY), transactionRef: `t${++txn}`,
  });
  if (opts.direct) await t.db.insert(s.entitlements).values({ userId: id, moduleId: ids.bonus!, source: "admin", startedAt: now, transactionRef: `t${++txn}` });
  if (opts.device !== false) {
    await t.db.insert(s.pushSubscriptions).values({ endpoint: `https://push.example.test/${id}`, userId: id, productId: ids.p!, p256dh: "k", auth: "a" });
  }
}

beforeAll(async () => {
  t = await createTestDb();
  const [p] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
  ids.p = p!.id;
  const [main] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
  ids.main = main!.id;
  const [bonus] = await t.db.insert(s.modules).values({
    productId: p!.id, slug: "bonus", position: 1, title: { "pt-BR": "Material extra" }, description: {}, kind: "bonus", dripDays: 7,
  }).returning();
  ids.bonus = bonus!.id;
  await t.db.insert(s.offerableModules).values({ offerableId: main!.id, moduleId: bonus!.id });
  await member("opened", 7.5);
  await member("waiting", 3);
  await member("old", 12);
  await member("direct", 7.5, { direct: true });
  await member("nodevice", 7.5, { device: false });
});
afterAll(() => t.close());

describe("bonus push job", () => {
  it("notifies only members whose bonus just opened, once", async () => {
    expect(await notifyOpenedBonuses(now)).toEqual({ notified: 1 });
    expect(sendNotification).toHaveBeenCalledTimes(1);
    const [sub, payload] = sendNotification.mock.calls[0] as unknown as [{ endpoint: string }, string];
    expect(sub.endpoint).toBe("https://push.example.test/opened");
    expect(JSON.parse(payload)).toEqual({
      title: "Seu bônus liberou: Material extra", body: "Já está na sua área de membros. Toque para acessar.",
      url: `/modulo/${ids.bonus}`, icon: "/api/brand/p/icon-192",
    });
    expect(await notifyOpenedBonuses(now)).toEqual({ notified: 0 });
    // Four days later "waiting" opens; "opened" is not repeated.
    expect(await notifyOpenedBonuses(new Date(now.getTime() + 4.5 * DAY))).toEqual({ notified: 1 });
    expect(sendNotification).toHaveBeenLastCalledWith(expect.objectContaining({ endpoint: "https://push.example.test/waiting" }), expect.any(String), expect.any(Object));
  });

  it("cron route needs the bearer secret", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(new Request("https://x.test/api/cron/bonus-push"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "s".repeat(32));
    const bad = new Request("https://x.test/api/cron/bonus-push", { headers: { authorization: `Bearer ${"x".repeat(32)}` } });
    expect((await GET(bad)).status).toBe(401);
    const ok = await GET(new Request("https://x.test/api/cron/bonus-push", { headers: { authorization: `Bearer ${"s".repeat(32)}` } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ notified: 0 });
  });
});
