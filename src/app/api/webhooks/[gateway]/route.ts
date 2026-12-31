import { after } from "next/server";
import { handleWebhook, MAX_BODY_BYTES } from "@/server/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ gateway: string }> }) {
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const { gateway } = await params;
  const { status } = await handleWebhook(gateway, await req.text(), req.headers, { after });
  return new Response(null, { status });
}
