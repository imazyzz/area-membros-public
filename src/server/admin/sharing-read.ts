import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { getDb } from "@/db";
import { accessLogs, user } from "@/db/schema";
import { flagSharing, SHARING_RULES, type SharingFlag } from "./sharing";

const since = (now: Date) => new Date(now.getTime() - SHARING_RULES.windowHours * 3600_000);
const cols = { userId: accessLogs.userId, ip: accessLogs.ip, country: accessLogs.country, userAgent: accessLogs.userAgent, createdAt: accessLogs.createdAt };

/** Page read (caller ran requireAdmin()). Loads only logs inside the window; thresholds live in SHARING_RULES. */
export async function listSharingFlags(now = new Date()): Promise<Array<SharingFlag & { name: string; email: string }>> {
  const db = getDb();
  const logs = await db.select(cols).from(accessLogs).where(gte(accessLogs.createdAt, since(now)));
  const flags = flagSharing(logs, SHARING_RULES, now);
  if (!flags.length) return [];
  const users = await db.select({ id: user.id, name: user.name, email: user.email }).from(user);
  const byId = new Map(users.map((u) => [u.id, u]));
  return flags
    .flatMap((f) => { const u = byId.get(f.userId); return u ? [{ ...f, name: u.name, email: u.email }] : []; })
    .sort((a, b) => b.reasons.length - a.reasons.length || b.devices - a.devices);
}

/** Flag for one user (person detail), or null. */
export async function getUserSharingFlag(userId: string, now = new Date()): Promise<SharingFlag | null> {
  const logs = await getDb().select(cols).from(accessLogs).where(and(eq(accessLogs.userId, userId), gte(accessLogs.createdAt, since(now))));
  return flagSharing(logs, SHARING_RULES, now)[0] ?? null;
}
