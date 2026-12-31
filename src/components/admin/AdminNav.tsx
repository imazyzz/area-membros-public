"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn, focusRing } from "@/lib/utils";

// Decorative 24px stroke icons; the link text is the accessible name.
const PATHS: Record<string, string> = {
  "/admin": "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  "/admin/pessoas": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  "/admin/assinaturas": "M2 5h20v14H2zM2 10h20M6 15h4",
  "/admin/compartilhamento": "M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6M8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
  "/admin/webhooks": "M22 12h-4l-3 9L9 3l-3 9H2",
  "/admin/auditoria": "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  "/admin/produtos": "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  "/admin/integracoes": "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4",
};

export function AdminNav({ label, items }: { label: string; items: { href: string; text: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 lg:mx-0 lg:grid lg:overflow-visible lg:px-0">
      {items.map(({ href, text }) => {
        const active = href === "/admin" ? path === href : path.startsWith(href);
        return (
          <Link
            key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center gap-3 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-foreground/70 hover:bg-foreground/5 hover:text-foreground",
              active && "bg-foreground/5 text-foreground", focusRing,
            )}
          >
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={PATHS[href]} />
            </svg>
            {text}
          </Link>
        );
      })}
    </nav>
  );
}
