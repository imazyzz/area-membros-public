import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { adminTheme } from "@/components/admin/ui";
import { LOCALES, t } from "@/i18n";
import { currentProduct, onAdminHost } from "@/server/product";
import { bodyFont, headingFonts } from "@/theme/fonts";
import "./globals.css";

// Reads the request host, so every render is dynamic and never queries the DB at build time.
export async function generateMetadata() {
  if (await onAdminHost()) return { title: t(LOCALES[0], "admin.nav.label") };
  const { name, slug } = await currentProduct();
  return {
    title: name,
    icons: { icon: `/api/brand/${slug}/favicon`, apple: `/api/brand/${slug}/apple-icon` },
    // iOS home-screen app (the manifest covers Android/desktop).
    appleWebApp: { capable: true, title: name, statusBarStyle: "black-translucent" },
  } satisfies Metadata;
}

export async function generateViewport(): Promise<Viewport> {
  if (await onAdminHost()) return {};
  return { themeColor: (await currentProduct()).theme.background, viewportFit: "cover" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The admin host has no product: neutral palette, body font for headings.
  const admin = await onAdminHost();
  const theme = admin ? null : (await currentProduct()).theme;
  const style = (theme
    ? { "--accent": theme.accent, "--bg": theme.background, "--surface": theme.surface, "--fg": theme.text }
    : adminTheme) as CSSProperties;
  return (
    <html
      lang={LOCALES[0]}
      style={style}
      className={`${headingFonts[theme?.headingFont ?? "inter"].variable} ${bodyFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
