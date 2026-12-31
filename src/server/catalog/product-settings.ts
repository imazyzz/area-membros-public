import "server-only";

import { and, arrayOverlaps, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { products } from "@/db/schema";
import type { MessageKey } from "@/i18n";
import { isAdminHost } from "@/server/product";
import { putR2Object } from "@/server/r2";
import { HEADING_FONTS, validateTheme } from "@/theme/tokens";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";

export type ProductField = "name" | "hosts" | "emailFrom" | "replyTo" | "accent" | "background" | "surface" | "text" | "headingFont" | "file";
export type ProductResult = { ok: true } | { error: MessageKey; fields?: Partial<Record<ProductField, MessageKey>> };

const MAX_HOSTS = 10;
const MAX_FILE = 1_000_000;
const HEX = z.string().regex(/^#[0-9a-f]{6}$/i).transform((c) => c.toLowerCase());
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
// "Name <email>" or a plain e-mail; the name excludes <, >, quotes and line breaks (header injection).
const NAMED_FROM = /^([^<>"\r\n]+?)\s*<([^<>\s]+)>$/;

/** Lowercased hostname without scheme, port or path; null when it is not a valid hostname. */
function normalizeHost(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`).hostname;
    // A numeric last label means an IP address (URL also normalizes forms like 0x7f.1): not a product domain.
    return HOSTNAME.test(host) && !/\.\d+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

function validEmailFrom(value: string) {
  if (/[\r\n]/.test(value)) return false;
  const email = NAMED_FROM.exec(value)?.[2] ?? value;
  return z.email().safeParse(email).success;
}

const fail = (error: MessageKey, field: ProductField): ProductResult => ({ error, fields: { [field]: error } });

export const updateProduct = defineOperation(
  z.object({
    productId: z.uuid(),
    name: z.string().trim().min(1).max(100),
    hosts: z.array(z.string().max(300)).max(MAX_HOSTS),
    emailFrom: z.string().trim().max(200),
    replyTo: z.string().trim().max(200).default(""),
    accent: HEX, background: HEX, surface: HEX, text: HEX,
    headingFont: z.enum(HEADING_FONTS),
  }),
  async ({ productId, name, emailFrom, replyTo, ...input }, { admin, currentHost }): Promise<ProductResult> => {
    const normalized = input.hosts.filter((h) => h.trim()).map(normalizeHost);
    if (normalized.some((h) => h === null)) return fail("product.invalidHost", "hosts");
    const hosts = [...new Set(normalized as string[])];
    // The admin host never serves a product (the root layout skips the product lookup there).
    if (hosts.some(isAdminHost)) return fail("product.hostTaken", "hosts");
    if (emailFrom && !validEmailFrom(emailFrom)) return fail("product.invalidEmailFrom", "emailFrom");
    if (replyTo && !z.email().safeParse(replyTo).success) return fail("product.invalidReplyTo", "replyTo");
    const colors = { accent: input.accent, background: input.background, surface: input.surface, text: input.text, headingFont: input.headingFont };
    const check = validateTheme({ ...colors, logoKey: "", faviconKey: "" });
    if (!check.ok) {
      const fields: Partial<Record<ProductField, MessageKey>> = {};
      for (const e of check.errors) {
        if (e.startsWith("text/")) fields.text = "product.contrastText";
        else if (e.startsWith("accent/")) fields.accent = "product.contrastAccent";
      }
      return { error: "product.themeInvalid", fields };
    }
    const db = getDb();
    // Dropping the host this admin is on would 404 the whole domain, /admin included.
    const here = normalizeHost(currentHost ?? "");
    if (here && !hosts.includes(here)) {
      const [current] = await db.select({ hosts: products.hosts }).from(products).where(eq(products.id, productId));
      if (current?.hosts.includes(here)) return fail("product.currentHostRequired", "hosts");
    }
    if (hosts.length) {
      const [taken] = await db.select({ id: products.id }).from(products)
        .where(and(ne(products.id, productId), arrayOverlaps(products.hosts, hosts))).limit(1);
      if (taken) return fail("product.hostTaken", "hosts");
    }
    const ok = await db.transaction(async (tx) => {
      // jsonb merge keeps logoKey/faviconKey (and any concurrent upload) untouched.
      const [row] = await tx.update(products)
        .set({ name, hosts, emailFrom: emailFrom || null, replyTo: replyTo || null, theme: sql`${products.theme} || ${JSON.stringify(colors)}::jsonb` })
        .where(eq(products.id, productId))
        .returning({ id: products.id });
      if (!row) return false;
      await audit(admin.user.id, "update_product", null, { productId, name, hosts, emailFrom: emailFrom || null, replyTo: replyTo || null, ...colors }, tx);
      return true;
    });
    if (!ok) return { error: "product.notFound" };
    return { ok: true };
  },
);

const KINDS = ["logo", "favicon"] as const;
const TYPES = {
  png: { mime: "image/png", kinds: KINDS },
  webp: { mime: "image/webp", kinds: KINDS },
  // ICO only as favicon: e-mail clients do not render it as a logo.
  ico: { mime: "image/x-icon", kinds: ["favicon"] },
} as const;

/** File type from magic bytes; the browser-sent type and file name are never trusted. */
function sniff(b: Uint8Array): keyof typeof TYPES | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "ico";
  return null;
}

export const uploadBrandAsset = defineOperation(
  z.instanceof(FormData)
    .transform((fd) => ({ productId: fd.get("productId"), kind: fd.get("kind"), file: fd.get("file") }))
    .pipe(z.object({ productId: z.uuid(), kind: z.enum(KINDS), file: z.instanceof(File) })),
  async ({ productId, kind, file }, { admin }): Promise<ProductResult> => {
    if (file.size > MAX_FILE) return fail("product.fileTooLarge", "file");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = sniff(bytes);
    if (!ext || !(TYPES[ext].kinds as readonly string[]).includes(kind)) return fail("product.badFileType", "file");
    const db = getDb();
    const [product] = await db.select({ slug: products.slug }).from(products).where(eq(products.id, productId));
    if (!product) return { error: "product.notFound" };
    // New key per upload so cached URLs never serve the old image.
    const key = `${product.slug}/brand/${kind}-${Date.now()}.${ext}`;
    await putR2Object(key, bytes, TYPES[ext].mime);
    const field = kind === "logo" ? "logoKey" : "faviconKey";
    await db.transaction(async (tx) => {
      await tx.update(products).set({ theme: sql`jsonb_set(${products.theme}, ${`{${field}}`}::text[], ${JSON.stringify(key)}::jsonb)` })
        .where(eq(products.id, productId));
      await audit(admin.user.id, "upload_brand_asset", null, { productId, kind, key }, tx);
    });
    return { ok: true };
  },
);
