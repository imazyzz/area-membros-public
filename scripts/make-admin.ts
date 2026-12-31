import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";

// .env.local for local runs; a DATABASE_URL set in the shell wins (e.g. production).
loadEnvConfig(process.cwd());

// Only way to create an admin: promotes an existing user. Never creates users.
async function main(raw: string | undefined) {
  if (!raw) throw new Error("usage: pnpm admin:make <email>");
  const [{ closeDatabase, getDb }, { user }] = await Promise.all([import("../src/db"), import("../src/db/schema")]);
  try {
    const updated = await getDb().update(user).set({ role: "admin" }).where(eq(user.email, raw.trim().toLowerCase())).returning({ id: user.id });
    if (updated.length === 0) throw new Error("user not found");
    console.log("ok");
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1]?.endsWith("make-admin.ts")) {
  main(process.argv[2]).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
