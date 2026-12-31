import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { mcpAssetUpload, mcpMutation } from "@/db/schema";

/** Each write removes at most 100 expired records per table; no scheduled service required. */
export async function purgeMcpHistory() {
  const cutoff = new Date(Date.now() - 30 * 86_400_000);
  const db = getDb();
  await db.execute(sql`delete from ${mcpMutation} where ${mcpMutation.id} in (
    select ${mcpMutation.id} from ${mcpMutation} where ${mcpMutation.createdAt} < ${cutoff}
    order by ${mcpMutation.createdAt}, ${mcpMutation.id} limit 100 for update skip locked
  )`);
  await db.execute(sql`delete from ${mcpAssetUpload} where ${mcpAssetUpload.id} in (
    select ${mcpAssetUpload.id} from ${mcpAssetUpload} where ${mcpAssetUpload.expiresAt} < ${cutoff}
    order by ${mcpAssetUpload.expiresAt}, ${mcpAssetUpload.id} limit 100 for update skip locked
  )`);
}
