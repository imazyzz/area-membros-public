import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getDatabaseUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import * as schema from "./schema";
import { currentDatabase, type DatabaseExecutor } from "./context";

const globals = globalThis as typeof globalThis & { __appPostgresPool?: Pool };
let cached: { client: Pool; db: NodePgDatabase<typeof schema> } | undefined;

const normalizeConnectionString = (raw: string) => {
  const url = new URL(raw);
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode && ["prefer", "require", "verify-ca"].includes(sslmode) && !url.searchParams.has("uselibpqcompat")) {
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
};

export function getDb(): DatabaseExecutor {
  const scoped = currentDatabase();
  if (scoped) return scoped;
  let client = globals.__appPostgresPool;
  if (!client) {
    client = new Pool({
      connectionString: normalizeConnectionString(getDatabaseUrl()),
      max: 5,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 10_000,
      keepAlive: true,
    });
    client.on("error", (error) => {
      logger.error({ code: (error as NodeJS.ErrnoException).code }, "Idle database connection failed");
    });
    globals.__appPostgresPool = client;
  }
  // Keep the pool through HMR, but rebuild the ORM when its schema module reloads.
  if (!cached || cached.client !== client) cached = { client, db: drizzle({ client, schema }) };
  return cached.db;
}

// Use only for owned shutdown/tests, never after each request.
export async function closeDatabase() {
  const client = globals.__appPostgresPool;
  delete globals.__appPostgresPool;
  cached = undefined;
  await client?.end();
}
