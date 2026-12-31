import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { listSharingFlags, getUserSharingFlag } = await import("@/server/admin/sharing-read");

const now = new Date("2026-11-04T12:00:00Z");
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.close(); });

describe("sharing reads", () => {
  it("lists flagged users sorted, only logs in window; per-user lookup", async () => {
    await t.db.insert(s.user).values([{ id: "a", name: "A", email: "a@x.test" }, { id: "b", name: "B", email: "b@x.test" }]);
    const row = (userId: string, i: number, country: string, ago = 1) => ({
      userId, sessionId: "s", ip: `1.1.1.${i}`, country, userAgent: `UA-${i}`, createdAt: new Date(now.getTime() - ago * 3600_000),
    });
    await t.db.insert(s.accessLogs).values([
      ...[0, 1, 2, 3].map((i) => row("a", i, "BR")),
      row("b", 0, "BR"), row("b", 1, "PT"), row("b", 2, "BR", 200), row("b", 3, "BR", 200), row("b", 4, "BR", 200),
    ]);
    const flags = await listSharingFlags(now);
    expect(flags.map((f) => [f.userId, f.email, f.reasons])).toEqual([["a", "a@x.test", ["devices"]], ["b", "b@x.test", ["countries"]]]);
    expect((await getUserSharingFlag("a", now))?.reasons).toEqual(["devices"]);
    expect(await getUserSharingFlag("nobody", now)).toBeNull();
  });
});
