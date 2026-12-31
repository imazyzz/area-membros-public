import type { MetadataRoute } from "next";
import { currentProduct } from "@/server/product";

// Per host: each product installs as its own app with its name, colors and icon.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { name, slug, theme } = await currentProduct();
  const icon = (size: 192 | 512) => ({ src: `/api/brand/${slug}/icon-${size}`, sizes: `${size}x${size}`, type: "image/png" });
  return {
    name,
    short_name: name,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: theme.background,
    theme_color: theme.background,
    icons: [icon(192), icon(512), { ...icon(512), purpose: "maskable" }],
  };
}
