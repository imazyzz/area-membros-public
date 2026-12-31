import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));

const { geoFromHeaders, recordAccess } = await import("@/server/access-log");
const h = (o: Record<string, string>) => new Headers(o);

describe("geoFromHeaders", () => {
  it("reads Vercel geo headers and decodes the city", () => {
    expect(geoFromHeaders(h({ "cf-connecting-ip": "1.2.3.4", "x-vercel-ip-country": "br", "x-vercel-ip-city": "S%C3%A3o%20Paulo" }))).toEqual({
      ip: "1.2.3.4", country: "BR", city: "São Paulo",
    });
  });
  it("falls back to cf-ipcountry", () => {
    expect(geoFromHeaders(h({ "cf-connecting-ip": "1.2.3.4", "cf-ipcountry": "PT" }))).toEqual({ ip: "1.2.3.4", country: "PT", city: null });
  });
  it("XX and T1 become null", () => {
    expect(geoFromHeaders(h({ "cf-ipcountry": "XX" })).country).toBeNull();
    expect(geoFromHeaders(h({ "cf-ipcountry": "T1" })).country).toBeNull();
  });
  it("invalid country shape becomes null", () => {
    expect(geoFromHeaders(h({ "cf-ipcountry": "BRA" })).country).toBeNull();
  });
  it("bad city encoding becomes null", () => {
    expect(geoFromHeaders(h({ "x-vercel-ip-city": "%E0%A4%A" })).city).toBeNull();
  });
  it("IP precedence: cf-connecting-ip, first x-forwarded-for, x-real-ip, unknown", () => {
    expect(geoFromHeaders(h({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })).ip).toBe("1.1.1.1");
    expect(geoFromHeaders(h({ "x-forwarded-for": " 2.2.2.2 , 3.3.3.3, 4.4.4.4" })).ip).toBe("2.2.2.2");
    expect(geoFromHeaders(h({ "x-real-ip": "5.5.5.5" })).ip).toBe("5.5.5.5");
    expect(geoFromHeaders(h({})).ip).toBe("unknown");
  });
  it("truncates ip to 64 and city to 128", () => {
    const g = geoFromHeaders(h({ "cf-connecting-ip": "a".repeat(100), "x-vercel-ip-city": "b".repeat(200) }));
    expect(g.ip).toHaveLength(64);
    expect(g.city).toHaveLength(128);
  });
});

describe("recordAccess", () => {
  beforeAll(async () => {
    t = await createTestDb();
    await t.db.insert(s.user).values({ id: "u1", name: "U1", email: "u1@example.test" });
  });
  afterAll(() => t.close());
  beforeEach(async () => {
    await t.db.delete(s.accessLogs).where(sql`true`);
  });

  const t0 = new Date("2026-11-04T12:00:00Z");
  const min = (n: number) => new Date(t0.getTime() + n * 60_000);
  const headers = h({ "cf-connecting-ip": "1.2.3.4", "cf-ipcountry": "BR", "user-agent": "u".repeat(600) });

  it("same session twice within 10 min logs once; geo and truncated UA stored", async () => {
    await recordAccess("u1", "s1", headers, t0);
    await recordAccess("u1", "s1", headers, min(10));
    const rows = await t.db.select().from(s.accessLogs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: "u1", sessionId: "s1", ip: "1.2.3.4", country: "BR" });
    expect(rows[0]!.userAgent).toHaveLength(512);
  });
  it("logs again after 61 min", async () => {
    await recordAccess("u1", "s1", headers, t0);
    await recordAccess("u1", "s1", headers, min(61));
    expect(await t.db.select().from(s.accessLogs)).toHaveLength(2);
  });
  it("another session logs independently", async () => {
    await recordAccess("u1", "s1", headers, t0);
    await recordAccess("u1", "s2", headers, min(1));
    expect(await t.db.select().from(s.accessLogs)).toHaveLength(2);
  });
  it("missing user-agent is stored as empty string", async () => {
    await recordAccess("u1", "s1", h({}), t0);
    expect((await t.db.select().from(s.accessLogs))[0]!.userAgent).toBe("");
  });
});
