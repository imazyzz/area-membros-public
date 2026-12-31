import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { APIError } from "better-auth/api";
import { z } from "zod";
import { getDb } from "@/db";
import { mcpAuthorization, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, user } from "@/db/schema";
import { audit } from "@/server/admin/audit";

async function activeAdmin(userId: string) {
  const [row] = await getDb().select({ id: user.id }).from(user)
    .where(and(eq(user.id, userId), eq(user.role, "admin"), eq(user.twoFactorEnabled, true), isNull(user.blockedAt)));
  return row;
}

/** Called only by the OAuth provider after its authenticated authorization flow. */
export async function integrationClaims(userId?: string) {
  if (!userId || !(await activeAdmin(userId))) throw new APIError("FORBIDDEN");
  const db = getDb();
  await db.insert(mcpAuthorization).values({ userId }).onConflictDoNothing();
  const [row] = await db.select().from(mcpAuthorization).where(eq(mcpAuthorization.userId, userId));
  return { mcp_version: row!.version };
}

const claimsSchema = z.object({ sub: z.string(), azp: z.string(), scope: z.string(), mcp_version: z.uuid() });

/** Claims must already have passed the provider's signature, audience, issuer and expiry checks. */
export async function authorizeMcpActor(raw: unknown) {
  const parsed = claimsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const claims = parsed.data;
  const scopes = claims.scope.split(" ");
  if (!scopes.includes("products:read") || !(await activeAdmin(claims.sub))) return null;
  const db = getDb();
  const [grant] = await db.select({ version: mcpAuthorization.version }).from(mcpAuthorization)
    .where(eq(mcpAuthorization.userId, claims.sub));
  if (grant?.version !== claims.mcp_version) return null;
  const [client] = await db.select({ disabled: oauthClient.disabled }).from(oauthClient).where(eq(oauthClient.clientId, claims.azp));
  if (!client || client.disabled) return null;
  const [consent] = await db.select({ scopes: oauthConsent.scopes }).from(oauthConsent)
    .where(and(eq(oauthConsent.userId, claims.sub), eq(oauthConsent.clientId, claims.azp))).limit(1);
  if (!consent?.scopes.includes("products:read")) return null;
  return { user: { id: claims.sub }, clientId: claims.azp, scopes: scopes.filter((scope) => consent.scopes.includes(scope)) };
}

export async function revokeMcpConnections(userId: string) {
  if (!(await activeAdmin(userId))) throw new APIError("FORBIDDEN");
  await getDb().transaction(async (tx) => {
    await tx.insert(mcpAuthorization).values({ userId, version: randomUUID() })
      .onConflictDoUpdate({ target: mcpAuthorization.userId, set: { version: randomUUID() } });
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
    await tx.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
    await audit(userId, "revoke_mcp_connections", null, {}, tx);
  });
}
