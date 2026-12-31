import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { entitlements } from "@/db/schema";
import { audit } from "@/server/admin/audit";

export async function grantByAdmin(args: {
  actorId: string; userId: string; offerableIds: string[]; moduleIds: string[]; startedAt?: Date;
}): Promise<void> {
  const { actorId, userId } = args;
  const startedAt = args.startedAt ?? new Date();
  const targets = [
    ...args.offerableIds.map((offerableId) => ({ offerableId, moduleId: null })),
    ...args.moduleIds.map((moduleId) => ({ offerableId: null, moduleId })),
  ];
  await getDb().transaction(async (tx) => {
    for (const target of targets) {
      const column = target.offerableId ? entitlements.offerableId : entitlements.moduleId;
      const [active] = await tx
        .select({ id: entitlements.id })
        .from(entitlements)
        .where(and(eq(entitlements.userId, userId), eq(entitlements.status, "active"), eq(column, (target.offerableId ?? target.moduleId)!)));
      if (active) continue;
      const [row] = await tx.insert(entitlements).values({ userId, ...target, source: "admin", startedAt }).returning({ id: entitlements.id });
      await audit(actorId, "grant", userId, { entitlementId: row!.id, ...target, startedAt: startedAt.toISOString() }, tx);
    }
  });
}

/** Already revoked or missing: no-op. */
export async function revokeEntitlement(args: { actorId: string; entitlementId: string; reason: string }): Promise<void> {
  const { actorId, entitlementId, reason } = args;
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(entitlements)
      .set({ status: "revoked", revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(entitlements.id, entitlementId), eq(entitlements.status, "active")))
      .returning({ userId: entitlements.userId, offerableId: entitlements.offerableId, moduleId: entitlements.moduleId });
    if (!row) return;
    await audit(actorId, "revoke", row.userId, { entitlementId, offerableId: row.offerableId, moduleId: row.moduleId, reason }, tx);
  });
}
