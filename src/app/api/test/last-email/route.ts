import { sentEmails } from "@/server/email/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** E2E only: last captured e-mail, optionally for `?to=`. 404 unless E2E=1 and not production. */
export function GET(req: Request) {
  if (process.env.E2E !== "1" || process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const to = new URL(req.url).searchParams.get("to");
  const email = sentEmails.findLast((e) => !to || e.to === to);
  return email ? Response.json(email) : new Response(null, { status: 404 });
}
