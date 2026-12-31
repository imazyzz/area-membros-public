import "server-only";
import { isXlsx } from "@/lib/xlsx";
import { deleteR2, headR2, readR2Head } from "@/server/r2";

const MB = 1_000_000;
const IMAGE = { png: "image/png", webp: "image/webp", jpg: "image/jpeg" } as const;

/** What each upload purpose accepts: extension → MIME (signed into the PUT), max bytes and R2 folder. */
export const PURPOSES = {
  cover: { dir: "covers", max: 3 * MB, types: IMAGE },
  banner: { dir: "banners", max: 3 * MB, types: IMAGE },
  popup: { dir: "popups", max: 3 * MB, types: IMAGE },
  pdf: { dir: "pdf", max: 50 * MB, types: { pdf: "application/pdf" } },
  xlsx: { dir: "xlsx", max: 50 * MB, types: { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } },
  audio: { dir: "audio", max: 300 * MB, types: { mp3: "audio/mpeg", m4a: "audio/mp4" } },
} as const;
export type Purpose = keyof typeof PURPOSES;

/** Extension for a browser-reported MIME (m4a comes as audio/x-m4a in some browsers). */
export function extFor(purpose: Purpose, mime: string): string | null {
  const types: Record<string, string> = PURPOSES[purpose].types;
  const wanted = mime === "audio/x-m4a" ? "audio/mp4" : mime;
  return Object.keys(types).find((ext) => types[ext] === wanted) ?? null;
}

export const mimeFor = (purpose: Purpose, ext: string): string => (PURPOSES[purpose].types as Record<string, string>)[ext]!;

/** Real file type from magic bytes; the browser-sent type and name are never trusted. */
function sniffUpload(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (ascii(0, 5) === "%PDF-") return "pdf";
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0)) return "mp3";
  if (ascii(4, 8) === "ftyp") return "m4a";
  return null;
}

const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Accepts a key only if the server could have issued it for this product and purpose, the object exists
 * within the size limit and its bytes match the extension. Mutations delete invalid objects; status reads opt out.
 */
export async function verifyUpload(productSlug: string, purpose: Purpose, key: string, { deleteInvalid = true } = {}): Promise<boolean> {
  const { dir, max, types } = PURPOSES[purpose];
  const pattern = new RegExp(`^${escape(productSlug)}/${dir}/[0-9a-f-]{36}\\.(${Object.keys(types).join("|")})$`);
  const ext = pattern.exec(key)?.[1];
  if (!ext) return false;
  const head = await headR2(key);
  const ok = head !== null && head.size > 0 && head.size <= max && (purpose === "xlsx"
    ? isXlsx(await readR2Head(key, head.size))
    : sniffUpload(await readR2Head(key, 16)) === ext);
  if (!ok && head && deleteInvalid) await deleteR2(key);
  return ok;
}
