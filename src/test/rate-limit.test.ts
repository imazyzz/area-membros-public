import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
// Better Auth turns rate limiting on in production only.
vi.stubEnv("NODE_ENV", "production");
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");

const { getAuth } = await import("@/server/auth");

const signIn = (ip: string) =>
  getAuth().handler(new Request("https://membros.example.test/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://membros.example.test", "x-forwarded-for": ip },
    body: JSON.stringify({ email: "ninguem@example.test", password: "errada1" }),
  }));

beforeAll(async () => { t = await createTestDb(); });
afterAll(() => t.close());

describe("sign-in rate limit", () => {
  it("blocks the 11th attempt in a minute per IP, in the database, without affecting another IP", async () => {
    for (let i = 0; i < 10; i++) expect((await signIn("203.0.113.7")).status).not.toBe(429);
    expect((await signIn("203.0.113.7")).status).toBe(429);
    expect((await signIn("198.51.100.9")).status).not.toBe(429);
    expect((await t.db.select().from(s.rateLimit)).length).toBeGreaterThan(0);
  });
});
