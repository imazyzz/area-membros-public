import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";

// .env.local for local runs; a DATABASE_URL set in the shell wins (e.g. production).
loadEnvConfig(process.cwd());

// Same minimum as emailAndPassword.minPasswordLength in src/server/auth.ts.
const MIN_PASSWORD = 6;

/** Reads a line without echoing it (the password never lands in shell history or argv). */
function askHidden(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
  let prompted = false;
  out._writeToOutput = (s) => {
    if (!prompted) {
      prompted = true;
      out.output.write(s);
    }
  };
  return new Promise((resolve) => rl.question(question, (answer) => {
    rl.close();
    process.stdout.write("\n");
    resolve(answer);
  }));
}

/** Inserts an admin with a credential account; refuses an e-mail that already exists. */
export async function createAdmin(rawEmail: string, name: string, password: string) {
  const email = rawEmail.trim().toLowerCase();
  if (password.length < MIN_PASSWORD) throw new Error("password too short");
  const [{ getDb }, { user, account }, { hashPassword }] = await Promise.all([
    import("../src/db"), import("../src/db/schema"), import("better-auth/crypto"),
  ]);
  const db = getDb();
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  if (existing) throw new Error("user already exists (use pnpm admin:make)");
  const id = randomUUID();
  const hash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id, name: name.trim(), email, role: "admin", emailVerified: true });
    await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
  });
  return id;
}

// Bootstrap only: creates the first admin when nobody can sign in yet (public sign-up is off).
// Use admin:make to promote an existing user.
async function main(rawEmail: string | undefined, name: string | undefined) {
  if (!rawEmail || !name) throw new Error('usage: pnpm admin:create <email> "<name>"');
  const { closeDatabase } = await import("../src/db");
  try {
    const password = await askHidden(`Password for ${rawEmail} (min ${MIN_PASSWORD}): `);
    if ((await askHidden("Repeat password: ")) !== password) throw new Error("passwords do not match");
    await createAdmin(rawEmail, name, password);
    console.log("ok: sign in at /entrar, then turn on 2FA at /admin/seguranca");
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1]?.endsWith("create-admin.ts")) {
  main(process.argv[2], process.argv[3]).catch((error: unknown) => {
    // The driver's cause says why (e.g. ECONNREFUSED, relation "user" does not exist); never the URL or password.
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    console.error(cause ? `${cause.code ?? ""} ${cause.message ?? ""}`.trim() : error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
