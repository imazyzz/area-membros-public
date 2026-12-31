import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { withDatabase, withMcpClient } from "@/db/context";
import { mcpMutation, products } from "@/db/schema";
import { purgeMcpHistory } from "./history";

type MutationRequest = {
  actor: { user: { id: string }; clientId: string };
  tool: string;
  requestId: string;
  expectedRevision?: number;
  input: unknown;
  productId: string | null | (() => Promise<string | null>);
};
type Success = { data: unknown; revision?: number; replayed?: boolean };
type MutationResult = Success | { error: "conflict" | "request_conflict" | "catalog.notFound" | "revision_required" };

class BusinessFailure extends Error {
  constructor(readonly data: unknown) { super("MCP mutation rejected"); }
}

// JSON object order cannot turn an otherwise identical retry into a different request.
function canonicalJson(value: unknown) {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      return Object.fromEntries(Object.keys(entry).sort().map((key) => [key, (entry as Record<string, unknown>)[key]]));
    }
    return entry;
  });
}

/** DB writes, service savepoints, audit, revision and the replay receipt commit together. */
export async function executeMcpMutation(request: MutationRequest, fn: () => Promise<unknown>): Promise<MutationResult> {
  const { actor, tool, requestId, expectedRevision, input } = request;
  const productIdentity = typeof request.productId === "function" ? "resolved-from-input" : request.productId;
  const inputHash = createHash("sha256").update(canonicalJson({ input, productId: productIdentity, expectedRevision })).digest("hex");
  try {
    return await withMcpClient(actor.clientId, () => getDb().transaction(async (tx) => withDatabase(tx, async () => {
      await purgeMcpHistory();
      // A request lock also covers product creation, where no product row exists yet.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([actor.user.id, tool, requestId])}, 0))`);
      const receiptKey = and(eq(mcpMutation.actorId, actor.user.id), eq(mcpMutation.tool, tool), eq(mcpMutation.requestId, requestId));
      const [receipt] = await tx.select({ inputHash: mcpMutation.inputHash, result: mcpMutation.result })
        .from(mcpMutation).where(receiptKey);
      if (receipt) {
        if (receipt.inputHash !== inputHash) return { error: "request_conflict" };
        return { ...(receipt.result as Success), replayed: true };
      }
      const productId = typeof request.productId === "function" ? await request.productId() : request.productId;
      if (typeof request.productId === "function") {
        if (tool !== "create_product" && !productId) return { error: "catalog.notFound" };
        if (productId && expectedRevision === undefined) return { error: "revision_required" };
      }
      if (productId) {
        const [product] = await tx.select({ revision: products.revision }).from(products)
          .where(eq(products.id, productId)).for("update");
        if (!product || (expectedRevision !== undefined && product.revision !== expectedRevision)) return { error: "conflict" };
      }
      const data = await fn();
      if (data && typeof data === "object" && ("error" in data || ("ok" in data && data.ok === false))) {
        throw new BusinessFailure(data);
      }
      const [product] = productId
        ? await tx.select({ revision: products.revision }).from(products).where(eq(products.id, productId))
        : [];
      // Normalize dates and undefined exactly as JSON persistence does, including the first response.
      const result = JSON.parse(JSON.stringify({ data: data ?? null, ...(product ? { revision: product.revision } : {}) })) as Success;
      await tx.insert(mcpMutation).values({ actorId: actor.user.id, tool, requestId, inputHash, result });
      return result;
    })));
  } catch (error) {
    if (error instanceof BusinessFailure) return { data: error.data };
    throw error;
  }
}
