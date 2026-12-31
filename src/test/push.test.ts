import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const member = { current: null as null | { user: { id: string } } };
let product: { id: string };
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
const sendNotification = vi.fn();
vi.mock("@/server/session", () => ({ getMember: async () => member.current, requireAdmin: async () => ({ user: { id: "u1" } }) }));
vi.mock("web-push", async (orig) => {
  const real = await orig<{ default: object }>();
  return { ...real, default: { ...real.default, sendNotification } };
});
vi.mock("@/server/product", () => ({ currentProduct: async () => product }));

const { savePushSubscription } = await import("@/server/push");
const { sendPush } = await import("@/server/push-send");
const { sendProductNotification } = await import("@/server/admin/notifications");
const { WebPushError } = await import("web-push");
const sub = (endpoint: string, auth = "YXV0aA") => ({ endpoint, keys: { p256dh: "BPk3-key_value", auth } });

beforeAll(async () => {
  t = await createTestDb();
  const [row] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
  product = row!;
  await t.db.insert(s.user).values({ id: "u1", name: "U", email: "u1@example.test" });
});
afterAll(() => t.close());

describe("savePushSubscription", () => {
  it("needs a signed-in member and a valid https subscription", async () => {
    expect(await savePushSubscription(sub("https://push.example.test/a"))).toEqual({ ok: false });
    member.current = { user: { id: "u1" } };
    expect(await savePushSubscription(sub("http://push.example.test/a"))).toEqual({ ok: false });
    expect(await savePushSubscription({ endpoint: "https://push.example.test/a" })).toEqual({ ok: false });
    expect(await t.db.select().from(s.pushSubscriptions)).toEqual([]);
  });

  it("stores one row per endpoint and updates keys on re-subscribe", async () => {
    member.current = { user: { id: "u1" } };
    expect(await savePushSubscription(sub("https://push.example.test/a"))).toEqual({ ok: true });
    expect(await savePushSubscription(sub("https://push.example.test/a", "bmV3"))).toEqual({ ok: true });
    const rows = await t.db.select().from(s.pushSubscriptions);
    expect(rows).toMatchObject([{ endpoint: "https://push.example.test/a", userId: "u1", productId: product.id, auth: "bmV3" }]);
  });
});

describe("sendPush", () => {
  const vapid = { VAPID_PUBLIC_KEY: "B".repeat(87), VAPID_PRIVATE_KEY: "a".repeat(43), VAPID_SUBJECT: "mailto:suporte@example.test" };
  const stub = (env: Record<string, string>) => Object.entries(env).forEach(([k, v]) => vi.stubEnv(k, v));

  it("does nothing without the three VAPID variables", async () => {
    stub({ ...vapid, VAPID_PRIVATE_KEY: "" });
    expect(await sendPush({ productId: product.id }, { title: "Oi" })).toEqual({ error: "not_configured" });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("sends to the product, drops gone subscriptions and counts other failures", async () => {
    stub(vapid);
    member.current = { user: { id: "u1" } };
    for (const e of ["b", "c"]) await savePushSubscription(sub(`https://push.example.test/${e}`));
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/b")) throw new WebPushError("gone", 410, {}, "", s.endpoint);
      if (s.endpoint.endsWith("/c")) throw new WebPushError("busy", 500, {}, "", s.endpoint);
      return { statusCode: 201, body: "", headers: {} };
    });
    expect(await sendPush({ productId: product.id }, { title: "Oi", url: "/trilha" })).toEqual({ sent: 1, failed: 1, removed: 1 });
    const [, payload, options] = sendNotification.mock.calls[0]!;
    expect(JSON.parse(payload as string)).toEqual({ title: "Oi", url: "/trilha" });
    expect(options).toMatchObject({ vapidDetails: { subject: "mailto:suporte@example.test" } });
    const left = (await t.db.select().from(s.pushSubscriptions)).map((r) => r.endpoint).sort();
    expect(left).toEqual(["https://push.example.test/a", "https://push.example.test/c"]);
  });

  it("admin broadcast accepts only same-origin paths and adds the product icon", async () => {
    stub(vapid);
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201, body: "", headers: {} });
    const base = { productId: product.id, title: "Aula nova", body: "" };
    for (const url of ["https://evil.test", "//evil.test", "/\\evil.test"]) {
      expect(await sendProductNotification({ ...base, url })).toEqual({ error: "invalid_input" });
    }
    expect(await sendProductNotification({ ...base, url: "" })).toEqual({ ok: true, sent: 2, failed: 0, removed: 0 });
    expect(JSON.parse(sendNotification.mock.calls[0]![1] as string)).toEqual({ title: "Aula nova", url: "/", icon: "/api/brand/p/icon-192" });
  });
});
