import { inflateRawSync } from "node:zlib";

/** Identify an OOXML spreadsheet by its ZIP directory and bounded metadata, without reading worksheets. */
export function isXlsx(bytes: Uint8Array): boolean {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 22 || b.readUInt32LE(0) !== 0x04034b50) return false;
  // ZIP comments are at most 65535 bytes. ZIP64 and encrypted packages are not supported.
  let end = b.length - 22;
  for (; end >= Math.max(0, b.length - 65557); end--) {
    if (b.readUInt32LE(end) === 0x06054b50 && end + 22 + b.readUInt16LE(end + 20) === b.length) break;
  }
  if (end < Math.max(0, b.length - 65557)) return false;
  if (b.readUInt16LE(end + 4) !== 0 || b.readUInt16LE(end + 6) !== 0) return false;
  const count = b.readUInt16LE(end + 10);
  if (count === 0xffff || count !== b.readUInt16LE(end + 8)) return false;
  const size = b.readUInt32LE(end + 12);
  let offset = b.readUInt32LE(end + 16);
  if (offset + size !== end) return false;
  const names = new Set<string>();
  const metadata = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || b.readUInt32LE(offset) !== 0x02014b50) return false;
    if (b.readUInt16LE(offset + 8) & 1) return false;
    const length = b.readUInt16LE(offset + 28);
    const next = offset + 46 + length + b.readUInt16LE(offset + 30) + b.readUInt16LE(offset + 32);
    if (next > end) return false;
    const local = b.readUInt32LE(offset + 42);
    if (local + 30 > offset || b.readUInt32LE(local) !== 0x04034b50) return false;
    const name = b.toString("utf8", offset + 46, offset + 46 + length);
    if (b.readUInt16LE(local + 26) !== length || b.toString("utf8", local + 30, local + 30 + length) !== name) return false;
    if (["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml"].includes(name)) {
      if (names.has(name)) return false;
      const start = local + 30 + length + b.readUInt16LE(local + 28);
      const compressedSize = b.readUInt32LE(offset + 20);
      const method = b.readUInt16LE(offset + 10);
      if (start + compressedSize > offset || b.readUInt16LE(local + 8) !== method) return false;
      const data = b.subarray(start, start + compressedSize);
      try {
        // shortcut: metadata capped at 1 MB; increase only for demonstrated large workbooks.
        if (b.readUInt32LE(offset + 24) > 1_000_000) return false;
        const xml = method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: 1_000_000 }) : null;
        if (!xml || xml.length > 1_000_000 || xml.length !== b.readUInt32LE(offset + 24)) return false;
        metadata.set(name, xml.toString("utf8"));
      } catch {
        return false;
      }
    }
    names.add(name);
    offset = next;
  }
  const types = metadata.get("[Content_Types].xml") ?? "";
  const workbook = metadata.get("xl/workbook.xml") ?? "";
  const rels = metadata.get("_rels/.rels") ?? "";
  return offset === end
    && /<Override\b[^>]*\bPartName=["']\/xl\/workbook\.xml["'][^>]*>/.test(types)
    && types.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")
    && !/macroEnabled|vbaProject/i.test(types)
    && /<workbook[\s>]/.test(workbook) && /(?:http:\/\/schemas.openxmlformats.org\/spreadsheetml\/2006\/main|http:\/\/purl.oclc.org\/ooxml\/spreadsheetml\/main)/.test(workbook)
    && /<Relationships[\s>]/.test(rels) && /\bTarget=["']\/?xl\/workbook\.xml["']/.test(rels);
}
