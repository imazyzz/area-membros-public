"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn, focusRing } from "@/lib/utils";
import { HomeIcon, SearchIcon, UserIcon } from "../icons";

export const NAV_ICONS = { "/": HomeIcon, "/busca": SearchIcon, "/conta": UserIcon } as const;
export type NavHref = keyof typeof NAV_ICONS;

// Module, section and trail pages belong to "Início".
export const navActive = (path: string, href: NavHref) =>
  href === "/" ? !path.startsWith("/busca") && !path.startsWith("/conta") : path.startsWith(href);

/** Mobile bottom tab bar (desktop uses MemberSidebar); the visible label is the accessible name. */
export function MemberNav({ label, items }: { label: string; items: { href: NavHref; text: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="grid grid-cols-3">
      {items.map(({ href, text }) => {
        const Icon = NAV_ICONS[href];
        const active = navActive(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "grid min-h-16 place-items-center gap-1 py-2 text-[11px] font-medium text-foreground/60 hover:text-foreground",
              active && "text-accent",
              focusRing,
            )}
          >
            <Icon />
            <span>{text}</span>
          </Link>
        );
      })}
    </nav>
  );
}
