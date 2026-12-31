import "server-only";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { oauthClient, oauthConsent } from "@/db/schema";
import { getBetterAuthSecret } from "@/lib/env";
import { requireAdmin } from "@/server/session";
import { MCP_SCOPES } from "./config";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Where the authorization code goes: the client's name is self-reported, this destination is what the admin must judge. */
export function redirectTarget(uri: string | null | undefined): { destination: string; loopback: boolean } | null {
  if (!uri || !URL.canParse(uri)) return null;
  const url = new URL(uri);
  const web = url.protocol === "http:" || url.protocol === "https:";
  return { destination: `${url.protocol}//${url.host}`, loopback: web && LOOPBACK.has(url.hostname) };
}

export async function getMcpConsent(query: string) {
  await requireAdmin();
  if (!(await verifyOAuthQueryParams(query, getBetterAuthSecret()))) return null;
  const params = new URLSearchParams(query);
  const clientId = params.get("client_id");
  const scopes = (params.get("scope") ?? "").split(" ").filter(Boolean);
  if (!clientId || scopes.some((scope) => !MCP_SCOPES.includes(scope))) return null;
  const [client] = await getDb()
    .select({ clientId: oauthClient.clientId, name: oauthClient.name, disabled: oauthClient.disabled, redirectUris: oauthClient.redirectUris })
    .from(oauthClient).where(eq(oauthClient.clientId, clientId));
  if (!client || client.disabled) return null;
  // No destination to show means no informed consent: refuse instead of rendering a blind "Authorize".
  const target = redirectTarget(params.get("redirect_uri") ?? client.redirectUris[0]);
  return target ? { clientId, name: client.name ?? clientId, scopes, ...target } : null;
}

export async function listMcpConnections() {
  const { user } = await requireAdmin();
  return getDb().select({ id: oauthConsent.id, clientId: oauthConsent.clientId, name: oauthClient.name, scopes: oauthConsent.scopes, createdAt: oauthConsent.createdAt })
    .from(oauthConsent).innerJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
    .where(and(eq(oauthConsent.userId, user.id), eq(oauthClient.disabled, false)))
    .orderBy(desc(oauthConsent.createdAt)).limit(100);
}
