import { describe, expect, it } from "vitest";
import { contrastRatio, DEFAULT_THEME, validateTheme } from "@/theme/tokens";

describe("theme", () => {
  it("computes WCAG contrast", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
    expect(contrastRatio("#ff4500", "#050505")).toBeGreaterThan(3);
  });
  it("accepts the Produto Base theme", () => {
    expect(validateTheme(DEFAULT_THEME)).toEqual({ ok: true });
  });
  it("rejects low text contrast", () => {
    expect(validateTheme({ ...DEFAULT_THEME, text: "#777777", background: "#808080" }).ok).toBe(false);
  });
  it("rejects low accent contrast", () => {
    expect(validateTheme({ ...DEFAULT_THEME, accent: "#060606" }).ok).toBe(false);
  });
  it("returns an error for invalid hex instead of throwing", () => {
    expect(validateTheme({ ...DEFAULT_THEME, accent: "red" }).ok).toBe(false);
    expect(validateTheme({ ...DEFAULT_THEME, surface: "#fff" }).ok).toBe(false);
  });
});
