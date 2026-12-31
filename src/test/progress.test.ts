import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const member = { current: { user: { id: "u1", locale: "pt-BR" } } };
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("@/server/session", () => ({ requireMember: async () => member.current }));

const { saveProgress, saveTrailDay } = await import("@/server/progress");
const { getProgress } = await import("@/server/progress-read");

const ids = {} as Record<string, string>;

beforeAll(async () => {
  t = await createTestDb();
  const [p] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
  const [main] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
  const [trail] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "trilha", name: "T", kind: "upsell" }).returning();
  const mods = await t.db.insert(s.modules).values([
    { productId: p!.id, slug: "a", position: 1, title: { "pt-BR": "A" }, description: {}, kind: "standard" },
    { productId: p!.id, slug: "t", position: 2, title: { "pt-BR": "T" }, description: {}, kind: "trail" },
  ]).returning();
  await t.db.insert(s.offerableModules).values([
    { offerableId: main!.id, moduleId: mods[0]!.id },
    { offerableId: trail!.id, moduleId: mods[1]!.id },
  ]);
  const items = await t.db.insert(s.contentItems).values([
    { moduleId: mods[0]!.id, position: 1, type: "audio", title: { "pt-BR": "Áudio" } },
    { moduleId: mods[1]!.id, position: 1, type: "audio", title: { "pt-BR": "Etapa 1" } },
  ]).returning();
  await t.db.insert(s.contentFiles).values([
    { itemId: items[0]!.id, locale: "pt-BR", r2Key: "a.mp3" },
    { itemId: items[1]!.id, locale: "pt-BR", r2Key: "d1.mp3" },
  ]);
  await t.db.insert(s.user).values([
    { id: "u1", name: "U1", email: "u1@example.test" },
    { id: "u2", name: "U2", email: "u2@example.test" },
  ]);
  await t.db.insert(s.entitlements).values({ userId: "u1", offerableId: main!.id, source: "webhook", startedAt: new Date(), transactionRef: "t1" });
  Object.assign(ids, { audio: items[0]!.id, day: items[1]!.id });
});
afterAll(() => t.close());
beforeEach(() => {
  member.current = { user: { id: "u1", locale: "pt-BR" } };
});

const rows = (userId: string, itemId: string) =>
  t.db.select().from(s.progress).where(and(eq(s.progress.userId, userId), eq(s.progress.itemId, itemId)));

describe("saveProgress", () => {
  it("no access to the item -> error, nothing written", async () => {
    member.current = { user: { id: "u2", locale: "pt-BR" } };
    expect(await saveProgress(ids.audio!, 30, false)).toEqual({ ok: false });
    expect(await rows("u2", ids.audio!)).toHaveLength(0);
  });

  it("locked trail item -> error, nothing written", async () => {
    expect(await saveTrailDay(ids.day!, true, 5)).toEqual({ ok: false });
    expect(await rows("u1", ids.day!)).toHaveLength(0);
  });

  it("with access writes, then updates the same row (upsert)", async () => {
    expect(await saveProgress(ids.audio!, 30.7, false)).toEqual({ ok: true });
    expect(await saveProgress(ids.audio!, 95, false)).toEqual({ ok: true });
    const r = await rows("u1", ids.audio!);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ positionSec: 95, completed: false });
  });

  it("completed stays true after a later partial save", async () => {
    await saveProgress(ids.audio!, 0, true);
    await saveProgress(ids.audio!, 12, false);
    expect((await rows("u1", ids.audio!))[0]).toMatchObject({ positionSec: 12, completed: true });
    expect(await getProgress("u1", [ids.audio!, ids.day!])).toEqual({ [ids.audio!]: { positionSec: 12, completed: true, score: null } });
  });

  it("rejects negative position and a bad id", async () => {
    expect(await saveProgress(ids.audio!, -1, false)).toEqual({ ok: false });
    expect(await saveProgress("nope", 1, false)).toEqual({ ok: false });
  });
});

describe("saveTrailDay", () => {
  it("score 11 or fractional -> rejected, nothing written", async () => {
    await t.db.insert(s.entitlements).values({
      userId: "u1", moduleId: (await t.db.select().from(s.modules).where(eq(s.modules.slug, "t")))[0]!.id,
      source: "admin", startedAt: new Date(),
    });
    expect(await saveTrailDay(ids.day!, true, 11)).toEqual({ ok: false });
    expect(await saveTrailDay(ids.day!, true, 2.5)).toEqual({ ok: false });
    expect(await rows("u1", ids.day!)).toHaveLength(0);
  });

  it("with access saves done + score, null score allowed", async () => {
    expect(await saveTrailDay(ids.day!, false, 7)).toEqual({ ok: true });
    expect(await saveTrailDay(ids.day!, true, 7)).toEqual({ ok: true });
    expect((await rows("u1", ids.day!))[0]).toMatchObject({ completed: true, score: 7 });
    expect(await saveTrailDay(ids.day!, true, null)).toEqual({ ok: true });
    expect((await rows("u1", ids.day!))[0]).toMatchObject({ score: null });
    expect(await saveTrailDay(ids.day!, false, null)).toEqual({ ok: true });
    expect((await rows("u1", ids.day!))[0]).toMatchObject({ completed: false });
  });

  it("listening to a trail day to the end never marks it done", async () => {
    expect(await saveProgress(ids.day!, 0, true)).toEqual({ ok: true });
    expect((await rows("u1", ids.day!))[0]).toMatchObject({ completed: false, positionSec: 0 });
    await saveTrailDay(ids.day!, true, null);
    await saveProgress(ids.day!, 40, true);
    expect((await rows("u1", ids.day!))[0]).toMatchObject({ completed: true, positionSec: 40 });
  });
});
