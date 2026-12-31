export const HEADING_FONTS = ["playfair", "inter", "lora"] as const;
export type HeadingFont = (typeof HEADING_FONTS)[number];

export type ThemeTokens = {
  accent: string;
  background: string;
  surface: string;
  text: string;
  logoKey: string;
  faviconKey: string;
  headingFont: HeadingFont;
};

export const DEFAULT_THEME: ThemeTokens = {
  accent: "#ff4500",
  background: "#050505",
  surface: "#111111",
  text: "#f5f2f0",
  logoKey: "produto-base/brand/logo.png",
  faviconKey: "produto-base/brand/favicon.png",
  headingFont: "playfair",
};

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two `#rrggbb` colors. */
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function validateTheme(t: ThemeTokens): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  for (const k of ["accent", "background", "surface", "text"] as const) {
    if (!HEX.test(t[k])) errors.push(`${k} must be #rrggbb`);
  }
  if (!HEADING_FONTS.includes(t.headingFont)) errors.push("headingFont is not allowed");
  if (errors.length) return { ok: false, errors };
  if (contrastRatio(t.text, t.background) < 4.5) errors.push("text/background contrast must be at least 4.5");
  if (contrastRatio(t.accent, t.background) < 3) errors.push("accent/background contrast must be at least 3");
  return errors.length ? { ok: false, errors } : { ok: true };
}
