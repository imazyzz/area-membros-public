import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");

const { createAdmin } = await import("../../scripts/create-admin");
const { getAuth } = await import("@/server/auth");

beforeAll(async () => { t = await createTestDb(); });
afterAll(() => t.close());

describe("admin:create", () => {
  it("creates an admin who can sign in, and refuses duplicates and short passwords", async () => {
    await expect(createAdmin("x@example.test", "X", "curta")).rejects.toThrow("password too short");
    const password = crypto.randomUUID();
    const id = await createAdmin(" Dono@Example.test ", "Dono", password);
    const [row] = await t.db.select().from(s.user).where(eq(s.user.id, id));
    expect(row).toMatchObject({ email: "dono@example.test", role: "admin", twoFactorEnabled: false });
    const res = await getAuth().api.signInEmail({ body: { email: "dono@example.test", password } });
    expect(res.user.id).toBe(id);
    await expect(createAdmin("dono@example.test", "Dono", password)).rejects.toThrow("already exists");
    // Six characters is the minimum, also for Better Auth (set/reset password).
    await createAdmin("seis@example.test", "Seis", "abc123");
    expect((await getAuth().$context).password.config.minPasswordLength).toBe(6);
  });
});
