import { cookies, headers } from "next/headers";
import Form from "next/form";
import Link from "next/link";
import { after } from "next/server";
import { PlayerProvider } from "@/components/AudioPlayer";
import { SearchIcon } from "@/components/icons";
import { AppPrompt, type AppPromptLabels } from "@/components/member/AppPrompt";
import { MemberNav, type NavHref } from "@/components/member/MemberNav";
import { MemberSidebar } from "@/components/member/MemberSidebar";
import { type Locale, t } from "@/i18n";
import { getVapidPublicKey } from "@/lib/env";
import { logger } from "@/lib/logger";
import { focusRing } from "@/lib/utils";
import { recordAccess } from "@/server/access-log";
import { requireMember } from "@/server/session";

const icon = `grid size-11 place-items-center rounded-full text-foreground/70 hover:bg-foreground/5 hover:text-foreground ${focusRing}`;

// Written by MemberSidebar on toggle; read here so the first paint already has the right width.
const SIDEBAR_COOKIE = "sidebar";
const PROMPT_KEYS = [
  "installTitle", "installText", "install", "iosText", "later", "notifyTitle", "notifyText", "notify", "notifyDenied", "notifyFailed",
] as const;
const promptLabels = (locale: Locale) =>
  Object.fromEntries(PROMPT_KEYS.map((k) => [k, t(locale, `pwa.${k}`)])) as AppPromptLabels;

// The root <html lang> stays LOCALES[0]; this wrapper carries the member's own locale.
export default async function MemberLayout({ children }: LayoutProps<"/">) {
  const { locale, product, user, session } = await requireMember();
  // Logging must never break or delay the page; no IP or user agent in the warning.
  const h = await headers();
  after(() => recordAccess(user.id, session.id, h).catch(() => logger.warn({ userId: user.id }, "access log failed")));
  const nav: { href: NavHref; text: string }[] = [
    { href: "/", text: t(locale, "nav.home") },
    { href: "/busca", text: t(locale, "nav.search") },
    { href: "/conta", text: t(locale, "account.nav") },
  ];
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed";
  return (
    // --sb: desktop sidebar width; follows the sidebar's own data-sidebar state without a client wrapper.
    <div lang={locale} className="flex flex-1 flex-col [--sb:15.5rem] has-[[data-sidebar=collapsed]]:[--sb:5rem]">
      <MemberSidebar
        collapsed={collapsed}
        cookie={SIDEBAR_COOKIE}
        items={nav}
        labels={{
          nav: t(locale, "nav.label"), menu: t(locale, "nav.menu"), collapse: t(locale, "nav.collapse"),
          expand: t(locale, "nav.expand"), home: t(locale, "nav.home"),
        }}
        brand={{ name: product.name, logo: `/api/brand/${product.slug}/logo`, icon: `/api/brand/${product.slug}/apple-icon` }}
        member={{ name: user.name, email: user.email }}
      />
      <header className="sticky top-0 z-30 border-b border-foreground/10 bg-background/90 backdrop-blur">
        <div className="flex h-16 items-center gap-3 px-4 transition-[padding] duration-[240ms] motion-reduce:transition-none md:pr-6 md:pl-[calc(var(--sb)+1.5rem)]">
          <Link href="/" aria-label={`${product.name} · ${t(locale, "nav.home")}`} className={`inline-flex min-h-11 items-center md:hidden ${focusRing}`}>
            {/* Plain img: the brand route 302s to a short-lived signed R2 URL that the image optimizer must not cache. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/brand/${product.slug}/logo`} alt={product.name} className="h-9 w-auto md:h-10" />
          </Link>
          <Form action="/busca" role="search" className="ml-auto hidden w-full max-w-xs md:block">
            <label className="relative block">
              <span className="sr-only">{t(locale, "search.label")}</span>
              <input
                type="search"
                name="q"
                placeholder={t(locale, "search.placeholder")}
                className={`h-11 w-full rounded-xl border border-foreground/10 bg-surface pr-10 pl-4 text-sm placeholder:text-foreground/50 ${focusRing}`}
              />
              <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-foreground/50"><SearchIcon size={18} /></span>
            </label>
          </Form>
          <Link href="/busca" aria-label={t(locale, "nav.search")} className={`ml-auto md:hidden ${icon}`}><SearchIcon /></Link>
        </div>
      </header>
      <PlayerProvider locale={locale}>
        <div className="flex flex-1 flex-col transition-[padding] duration-[240ms] motion-reduce:transition-none md:pl-(--sb)">
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 md:px-8 md:pb-12">
            <AppPrompt vapidKey={getVapidPublicKey()} labels={promptLabels(locale)} />
            {children}
          </main>
        </div>
      </PlayerProvider>
      {/* Mobile: bottom tab bar; the audio player sits right above it. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-foreground/10 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <MemberNav label={t(locale, "nav.label")} items={nav} />
      </div>
    </div>
  );
}
