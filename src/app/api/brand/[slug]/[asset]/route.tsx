import "server-only";
import { ImageResponse } from "next/og";
import { getProductBySlug } from "@/server/product";
import { signR2Get } from "@/server/r2";

// Square PNG app icons (PWA manifest and iOS home screen) rendered from the favicon on the theme background.
const ICON_SIZES: Record<string, number> = { "icon-192": 192, "icon-512": 512, "apple-icon": 180 };

// Brand assets are public by nature (e-mail clients need an absolute URL); the only public file path.
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; asset: string }> }) {
  const { slug, asset } = await params;
  const size = ICON_SIZES[asset];
  if (asset !== "logo" && asset !== "favicon" && !size) return new Response(null, { status: 404 });
  const row = await getProductBySlug(slug);
  if (!row) return new Response(null, { status: 404 });
  const { theme } = row;
  if (!size) {
    const url = await signR2Get(asset === "logo" ? theme.logoKey : theme.faviconKey, 3600);
    return new Response(null, { status: 302, headers: { location: url, "cache-control": "public, max-age=300" } });
  }
  // The renderer reads PNG only (not ICO/WebP); other favicons fall back to the product initial.
  const src = theme.faviconKey.endsWith(".png") ? await signR2Get(theme.faviconKey, 300) : null;
  const inner = Math.round(size * 0.62);
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: theme.background }}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og, not the browser.
          <img src={src} alt="" width={inner} height={inner} style={{ objectFit: "contain" }} />
        ) : (
          <span style={{ color: theme.accent, fontSize: inner, fontWeight: 700 }}>{row.name.slice(0, 1).toUpperCase()}</span>
        )}
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=3600" } },
  );
}
