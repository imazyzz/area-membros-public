import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";

vi.mock("server-only", () => ({}));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { integrationClaims, authorizeMcpActor, revokeMcpConnections } = await import("./authorization");

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: "owner", email: "owner@example.test", name: "Owner", role: "admin", twoFactorEnabled: true });
  await t.db.insert(s.oauthClient).values({ id: "client", clientId: "client", redirectUris: ["http://localhost:1234/callback"] });
  await t.db.insert(s.oauthConsent).values({ id: "consent", clientId: "client", userId: "owner", scopes: ["products:read", "products:write"], createdAt: new Date(), updatedAt: new Date() });
});
afterAll(() => t.close());

it("requires active admin, 2FA, consent, granted scope and the current token generation", async () => {
  const extra = await integrationClaims("owner");
  const claims = { sub: "owner", azp: "client", scope: "products:read products:write", ...extra };
  expect(await authorizeMcpActor(claims)).toMatchObject({ user: { id: "owner" } });
  expect(await authorizeMcpActor({ ...claims, scope: "offline_access" })).toBeNull();
  expect(await authorizeMcpActor({ ...claims, azp: "other" })).toBeNull();
  expect(await authorizeMcpActor({ ...claims, mcp_version: crypto.randomUUID() })).toBeNull();
  await t.db.update(s.user).set({ blockedAt: new Date() }).where(eq(s.user.id, "owner"));
  expect(await authorizeMcpActor(claims)).toBeNull();
  await expect(integrationClaims("owner")).rejects.toThrow();
  await t.db.update(s.user).set({ blockedAt: null, twoFactorEnabled: false }).where(eq(s.user.id, "owner"));
  expect(await authorizeMcpActor(claims)).toBeNull();
  await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, "owner"));
  await revokeMcpConnections("owner");
  expect(await authorizeMcpActor(claims)).toBeNull();
  expect(await t.db.select().from(s.oauthConsent)).toEqual([]);
});
