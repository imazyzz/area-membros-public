import "server-only";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { currentMcpClient } from "@/db/context";

type Writer = Pick<ReturnType<typeof getDb>, "insert">;

/** Single writer of `audit_log`; pass `db` (a transaction) to commit the row with the change it records. */
export async function audit(
  actorId: string,
  action: string,
  targetUserId: string | null,
  details: Record<string, unknown>,
  db: Writer = getDb(),
): Promise<void> {
  const clientId = currentMcpClient();
  await db.insert(auditLog).values({ actorId, action, targetUserId, details: clientId ? { ...details, mcpClientId: clientId } : details });
}
