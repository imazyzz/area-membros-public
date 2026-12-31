import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { join } from "node:path";
import * as schema from "@/db/schema";

// In-memory Postgres with the versioned migrations applied; never touches a real database.
export async function createTestDb() {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  const folder = join(process.cwd(), "drizzle");
  await migrate(db, { migrationsFolder: folder });
  return { db, close: () => client.close() };
}
