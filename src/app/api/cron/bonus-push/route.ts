import { timingSafeEqual } from "node:crypto";
import { getCronSecret } from "@/lib/env";
import { logger } from "@/lib/logger";
import { notifyOpenedBonuses } from "@/server/bonus-push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const authorized = (header: string | null, secret: string | undefined) => {
  if (!secret || !header) return false;
  const [a, b] = [Buffer.from(header), Buffer.from(`Bearer ${secret}`)];
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Daily job (vercel.json; any scheduler can call it with "Authorization: Bearer $CRON_SECRET"). */
export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"), getCronSecret())) return new Response(null, { status: 401 });
  const result = await notifyOpenedBonuses();
  logger.info(result, "bonus push run");
  return Response.json(result);
}
