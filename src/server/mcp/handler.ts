import "server-only";
import { randomUUID } from "node:crypto";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimit } from "@/db/schema";
import { getAuth } from "@/server/auth";
import { authorizeMcpActor } from "./authorization";
import { mcpOrigin, mcpResource } from "./config";
import { createMcpServer } from "./server";

async function withinRateLimit(actorId: string) {
  const now = Date.now();
  const cutoff = now - 60_000;
  const [row] = await getDb().insert(rateLimit).values({ id: randomUUID(), key: `mcp:${actorId}`, count: 1, lastRequest: now })
    .onConflictDoUpdate({ target: rateLimit.key, set: {
      count: sql`case when ${rateLimit.lastRequest} < ${cutoff} then 1 else least(${rateLimit.count} + 1, 121) end`,
      lastRequest: sql`case when ${rateLimit.lastRequest} < ${cutoff} then ${now} else ${rateLimit.lastRequest} end`,
    } }).returning({ count: rateLimit.count });
  return row!.count <= 120;
}

export async function handleMcp(request: Request) {
  const origin = mcpOrigin();
  if (new URL(request.url).origin !== origin) return new Response(null, { status: 404 });
  const suppliedOrigin = request.headers.get("origin");
  if (suppliedOrigin && suppliedOrigin !== origin) return new Response(null, { status: 403 });
  // Discovery must not open a database connection just to reject missing credentials.
  if (!request.headers.get("authorization")) return Response.json({ error: "authentication_required" }, { status: 401, headers: {
    "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="products:read products:write offline_access"`,
    "Cache-Control": "no-store",
  } });
  const response = await requireMcpAuth(getAuth(), async (req, claims) => {
    const actor = await authorizeMcpActor(claims);
    if (!actor) return Response.json({ error: "access_denied" }, { status: 403 });
    if (!(await withinRateLimit(actor.user.id))) return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });
    // Both current envelopes and older CLI clients use the SDK's stateless implementation.
    const handler = createMcpHandler(() => createMcpServer(actor).server, { legacy: "stateless", maxRequestBodySize: 262144 });
    return handler.fetch(req);
  }, { resource: mcpResource(), requiredScopes: ["products:read"], challengeScopes: ["products:read", "products:write", "offline_access"] })(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
