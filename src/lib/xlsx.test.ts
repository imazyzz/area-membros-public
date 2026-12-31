import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isXlsx } from "./xlsx";

const workbook = readFileSync(new URL("../test/fixtures/workbook.xlsx", import.meta.url));

describe("XLSX package identification", () => {
  it("accepts a spreadsheet ZIP package", () => {
    expect(isXlsx(workbook)).toBe(true);
  });
  it("rejects empty files, truncated ZIPs, and unrelated ZIPs", () => {
    expect(isXlsx(new Uint8Array())).toBe(false);
    expect(isXlsx(workbook.subarray(0, 100))).toBe(false);
    expect(isXlsx(Buffer.from(workbook.toString("latin1").replaceAll("xl/workbook.xml", "xx/workbook.xml"), "latin1"))).toBe(false);
  });
  it("rejects macro-enabled workbooks renamed as XLSX", () => {
    expect(isXlsx(readFileSync(new URL("../test/fixtures/macro-workbook.zip", import.meta.url)))).toBe(false);
  });
  it("rejects corrupted XML payloads despite valid directory names", () => {
    const corrupt = Buffer.from(workbook);
    let offset = 0;
    while (corrupt.readUInt32LE(offset) === 0x04034b50) {
      const size = corrupt.readUInt32LE(offset + 18);
      const start = offset + 30 + corrupt.readUInt16LE(offset + 26) + corrupt.readUInt16LE(offset + 28);
      corrupt.fill(0, start, start + size);
      offset = start + size;
    }
    expect(isXlsx(corrupt)).toBe(false);
  });
  it("rejects invalid central directory offsets", () => {
    const corrupt = Buffer.from(workbook);
    corrupt.writeUInt32LE(0xffffffff, corrupt.length - 6);
    expect(isXlsx(corrupt)).toBe(false);
  });
});
