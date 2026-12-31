import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { mcpAssetUpload } from "@/db/schema/mcp-assets";
import { LOCALES } from "@/i18n";
import { verifyUpload } from "@/server/admin/upload-check";
import { updateBanner } from "@/server/catalog/banners";
import { setModuleCover } from "@/server/catalog/content";
import { setItemFile } from "@/server/catalog/items";
import { setPopupImage } from "@/server/catalog/popup";
import { uploadBrandAsset } from "@/server/catalog/product-settings";
import { requestUpload } from "@/server/catalog/uploads";
import { signR2Put } from "@/server/r2";
import { mcpOrigin } from "@/server/mcp/config";

type Actor = { user: { id: string } };
type Ticket = typeof mcpAssetUpload.$inferSelect;
const purposes = ["pdf", "audio", "xlsx", "cover", "banner", "popup", "logo", "favicon"] as const;
const brand = (purpose: string) => purpose === "logo" || purpose === "favicon";
const invalid = { error: "upload.invalid" as const };
export const requestMcpAssetUploadSchema = z.object({
  productId: z.uuid(), purpose: z.enum(purposes), mime: z.string().max(100), size: z.number().int().positive().max(300_000_000),
});
export const getMcpAssetUploadSchema = z.object({ ticketId: z.uuid() });
export const attachMcpAssetSchema = z.object({
  ticketId: z.uuid(), targetId: z.uuid(), locale: z.enum(LOCALES).default("pt-BR"),
  targetKind: z.enum(["banner", "bannerMobile"]).default("banner"),
});
export const uploadMcpBrandAssetSchema = z.instanceof(FormData).transform((data) => ({
  ticketId: data.get("ticketId"), file: data.get("file"),
})).pipe(z.object({ ticketId: z.uuid(), file: z.instanceof(File) }));

async function ticketFor(ticketId: string, actor: Actor) {
  const [ticket] = await getDb().select().from(mcpAssetUpload)
    .where(and(eq(mcpAssetUpload.id, ticketId), eq(mcpAssetUpload.actorId, actor.user.id)));
  return ticket ?? null;
}
const expired = (ticket: Ticket) => ticket.expiresAt.getTime() <= Date.now();
const dto = (ticket: Ticket) => ({
  ticketId: ticket.id, productId: ticket.productId, purpose: ticket.purpose, key: ticket.key, mime: ticket.mime,
  size: ticket.size, expiresAt: ticket.expiresAt.toISOString(), completedAt: ticket.completedAt?.toISOString() ?? null,
});

export async function requestMcpAssetUpload(raw: unknown, actor: Actor) {
  const parsed = requestMcpAssetUploadSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" as const };
  const input = parsed.data;
  let key: string | null = null;
  let url: string | null = null;
  let mime = input.mime;
  if (brand(input.purpose)) {
    if (input.size > 1_000_000) return { error: "product.fileTooLarge" as const };
    const allowed = input.purpose === "logo" ? ["image/png", "image/webp"] : ["image/png", "image/webp", "image/x-icon", "image/vnd.microsoft.icon"];
    if (!allowed.includes(mime)) return { error: "product.badFileType" as const };
    const [product] = await getDb().select({ id: s.products.id }).from(s.products).where(eq(s.products.id, input.productId));
    if (!product) return { error: "product.notFound" as const };
  } else {
    const result = await requestUpload.execute(requestUpload.schema.parse(input), { admin: actor });
    if (!("ok" in result)) return result;
    ({ key, url, mime } = result);
  }
  const [ticket] = await getDb().insert(mcpAssetUpload).values({
    actorId: actor.user.id, productId: input.productId, purpose: input.purpose, key, mime, size: input.size,
    expiresAt: new Date(Date.now() + 600_000),
  }).returning();
  return { ok: true as const, ...dto(ticket!), url, uploadPage: `${mcpOrigin()}/admin/integracoes/uploads/${ticket!.id}` };
}

export async function getMcpAssetUpload(raw: unknown, actor: Actor) {
  const parsed = getMcpAssetUploadSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" as const };
  const ticket = await ticketFor(parsed.data.ticketId, actor);
  if (!ticket || (expired(ticket) && !ticket.completedAt)) return invalid;
  let uploaded = false;
  if (!ticket.completedAt && ticket.key && !brand(ticket.purpose)) {
    const [product] = await getDb().select({ slug: s.products.slug }).from(s.products).where(eq(s.products.id, ticket.productId));
    const purpose = z.enum(["pdf", "audio", "xlsx", "cover", "banner", "popup"]).parse(ticket.purpose);
    uploaded = Boolean(product && await verifyUpload(product.slug, purpose, ticket.key, { deleteInvalid: false }));
  }
  return { ok: true as const, ...dto(ticket), status: ticket.completedAt ? "completed" as const : uploaded ? "uploaded" as const : "pending" as const };
}

/** Authenticated browser fallback: signing never extends the persisted deadline. */
export async function prepareMcpAssetUpload(raw: unknown, actor: Actor) {
  const parsed = getMcpAssetUploadSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" as const };
  const ticket = await ticketFor(parsed.data.ticketId, actor);
  if (!ticket || expired(ticket) || ticket.completedAt || !ticket.key || !ticket.mime) return invalid;
  const remaining = Math.floor((ticket.expiresAt.getTime() - Date.now()) / 1000);
  if (remaining < 1) return invalid;
  return { ok: true as const, url: await signR2Put(ticket.key, ticket.mime, ticket.size, remaining), mime: ticket.mime, size: ticket.size };
}

export async function uploadMcpBrandAsset(raw: unknown, actor: Actor) {
  const parsed = uploadMcpBrandAssetSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" as const };
  const ticket = await ticketFor(parsed.data.ticketId, actor);
  if (!ticket || expired(ticket) || ticket.completedAt || !brand(ticket.purpose)) return invalid;
  const data = new FormData();
  data.set("productId", ticket.productId);
  data.set("kind", ticket.purpose);
  data.set("file", parsed.data.file);
  const result = await uploadBrandAsset.execute(uploadBrandAsset.schema.parse(data), { admin: actor });
  if ("ok" in result) await getDb().update(mcpAssetUpload).set({ completedAt: new Date() })
    .where(and(eq(mcpAssetUpload.id, ticket.id), eq(mcpAssetUpload.actorId, actor.user.id), isNull(mcpAssetUpload.completedAt)));
  return result;
}

export async function attachMcpAsset(raw: unknown, actor: Actor) {
  const parsed = attachMcpAssetSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" as const };
  const { ticketId, targetId, locale, targetKind } = parsed.data;
  const db = getDb();
  const [ticket] = await db.select().from(mcpAssetUpload)
    .where(and(eq(mcpAssetUpload.id, ticketId), eq(mcpAssetUpload.actorId, actor.user.id)));
  if (!ticket || expired(ticket) || ticket.completedAt || !ticket.key || brand(ticket.purpose)) return invalid;
  const ctx = { admin: actor };
  let result;
  if (ticket.purpose === "pdf" || ticket.purpose === "audio" || ticket.purpose === "xlsx") {
    const [item] = await db.select({ productId: s.modules.productId, type: s.contentItems.type }).from(s.contentItems)
      .innerJoin(s.modules, eq(s.modules.id, s.contentItems.moduleId)).where(eq(s.contentItems.id, targetId));
    if (item?.productId !== ticket.productId || item.type !== ticket.purpose) return invalid;
    result = await setItemFile.execute(setItemFile.schema.parse({ itemId: targetId, locale, key: ticket.key }), ctx);
  } else if (ticket.purpose === "cover") {
    const [mod] = await db.select({ productId: s.modules.productId }).from(s.modules).where(eq(s.modules.id, targetId));
    if (mod?.productId !== ticket.productId) return invalid;
    result = await setModuleCover.execute(setModuleCover.schema.parse({ moduleId: targetId, key: ticket.key }), ctx);
  } else if (ticket.purpose === "popup") {
    if (targetId !== ticket.productId) return invalid;
    result = await setPopupImage.execute(setPopupImage.schema.parse({ productId: targetId, imageKey: ticket.key }), ctx);
  } else if (ticket.purpose === "banner") {
    const [banner] = await db.select().from(s.banners).where(eq(s.banners.id, targetId));
    if (banner?.productId !== ticket.productId) return invalid;
    result = await updateBanner.execute(updateBanner.schema.parse({
      bannerId: targetId, href: banner.href ?? "", alt: banner.alt, active: banner.active,
      ...(targetKind === "bannerMobile" ? { mobileImageKey: ticket.key } : { imageKey: ticket.key }),
    }), ctx);
  } else return invalid;
  if ("ok" in result) await db.update(mcpAssetUpload).set({ completedAt: new Date() }).where(eq(mcpAssetUpload.id, ticketId));
  return result;
}
