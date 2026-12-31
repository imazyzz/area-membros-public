import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createTestDb } from "./db";

it("boots an in-memory Postgres, runs a query and closes", async () => {
  const { db, close } = await createTestDb();
  try {
    const result = await db.execute(sql`select 1 as one`);
    expect(result.rows).toEqual([{ one: 1 }]);
  } finally {
    await close();
  }
});
