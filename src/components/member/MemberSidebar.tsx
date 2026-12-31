"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn, focusRing } from "@/lib/utils";
import { ChevronIcon } from "../icons";
import { NAV_ICONS, type NavHref, navActive } from "./MemberNav";

/**
 * Desktop sidebar (md+), adapted from the 21st.dev "Sidebar" by wensity: brand header, section label,
 * items with an active pill and accent bar, member footer, and a collapse toggle down to an icon rail.
 * The state lives in a cookie so the server renders the right width; the shell reads it via `data-sidebar`.
 */
export function MemberSidebar(p: {
  collapsed: boolean;
  /** Cookie that remembers the state ("collapsed" | "open"). */
  cookie: string;
  items: { href: NavHref; text: string }[];
  labels: { nav: string; menu: string; collapse: string; expand: string; home: string };
  brand: { name: string; logo: string; icon: string };
  member: { name: string; email: string };
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(p.collapsed);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${p.cookie}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };
  const toggleLabel = collapsed ? p.labels.expand : p.labels.collapse;
  return (
    <aside
      data-sidebar={collapsed ? "collapsed" : "open"}
      className="fixed inset-y-0 left-0 z-40 hidden w-(--sb) flex-col overflow-hidden border-r border-foreground/10 bg-surface transition-[width] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none md:flex"
    >
      <div className={cn("flex h-16 shrink-0 items-center gap-2", collapsed ? "justify-center" : "px-4")}>
        <Link href="/" aria-label={`${p.brand.name} · ${p.labels.home}`} className={cn("inline-flex min-h-11 min-w-0 items-center rounded-lg", focusRing)}>
          {/* Plain img: the brand route 302s to a short-lived signed R2 URL that the image optimizer must not cache. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={collapsed ? p.brand.icon : p.brand.logo} alt={p.brand.name} className={collapsed ? "size-9 rounded-lg" : "h-9 w-auto max-w-40 object-contain"} />
        </Link>
        {!collapsed && (
          <button type="button" onClick={toggle} aria-label={toggleLabel} aria-expanded className={cn("ml-auto grid size-9 place-items-center rounded-lg text-foreground/60 hover:bg-foreground/5 hover:text-foreground", focusRing)}>
            <ChevronIcon dir="left" />
          </button>
        )}
      </div>

      <nav aria-label={p.labels.nav} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <p aria-hidden className={cn("h-7 px-3 pt-2 text-[11px] font-semibold tracking-[0.08em] text-foreground/45 uppercase transition-opacity", collapsed && "opacity-0")}>
          {p.labels.menu}
        </p>
        <ul className="grid gap-1">
          {p.items.map(({ href, text }) => {
            const Icon = NAV_ICONS[href];
            const active = navActive(path, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  title={collapsed ? text : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-11 items-center gap-3 rounded-xl text-[15px] font-medium whitespace-nowrap transition-colors",
                    collapsed ? "justify-center" : "px-3",
                    active ? "bg-foreground/[.07] text-foreground" : "text-foreground/65 hover:bg-foreground/[.04] hover:text-foreground",
                    focusRing,
                  )}
                >
                  {active && <span aria-hidden className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-accent" />}
                  <span className={cn("grid size-6 shrink-0 place-items-center", active && "text-accent")}><Icon /></span>
                  <span className={collapsed ? "sr-only" : "truncate"}>{text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className={cn("grid shrink-0 gap-2 border-t border-foreground/10 py-3", collapsed ? "justify-items-center px-2" : "px-4")}>
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent/15 font-semibold text-accent">
            {p.member.name.trim().slice(0, 1).toUpperCase() || "·"}
          </span>
          <span className={collapsed ? "sr-only" : "grid min-w-0"}>
            <span className="truncate text-sm font-medium">{p.member.name}</span>
            <span className="truncate text-xs text-foreground/55">{p.member.email}</span>
          </span>
        </div>
        {collapsed && (
          <button type="button" onClick={toggle} aria-label={toggleLabel} aria-expanded={false} className={cn("grid size-9 place-items-center rounded-lg text-foreground/60 hover:bg-foreground/5 hover:text-foreground", focusRing)}>
            <ChevronIcon dir="right" />
          </button>
        )}
      </div>
    </aside>
  );
}
