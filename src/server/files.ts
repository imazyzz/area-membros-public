import "server-only";
import { z } from "zod";
import { isLocale } from "@/i18n";
import { canAccessItem } from "./access";
import { signR2Get } from "./r2";
import { getMember } from "./session";

const CONTENT_TYPES: Record<string, string> = { pdf: "application/pdf", audio: "audio/mpeg", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

/** Member files live behind this 5-minute URL; there is no permanent link. Never log the result. */
export const signedFileUrl = (r2Key: string, type?: string): Promise<string> =>
  signR2Get(r2Key, 300, { contentType: type ? CONTENT_TYPES[type] : undefined, inline: type !== "xlsx" });

/** 302 to a signed URL, or one identical 404 for every failure (no information leak). */
export async function serveMemberFile(itemId: string, now?: Date): Promise<Response> {
  const notFound = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  if (!z.uuid().safeParse(itemId).success) return notFound();
  const member = await getMember();
  if (!member || !isLocale(member.user.locale)) return notFound();
  const access = await canAccessItem(member.user.id, itemId, member.user.locale, now);
  if (!access.ok || !access.r2Key) return notFound();
  return new Response(null, {
    status: 302,
    headers: { location: await signedFileUrl(access.r2Key, access.type), "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}
