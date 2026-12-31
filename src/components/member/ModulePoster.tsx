import Link from "next/link";
import { type Locale, t } from "@/i18n";
import { dripCountdown } from "@/lib/countdown";
import { cn, focusRing } from "@/lib/utils";
import type { HomeModule } from "@/server/catalog-home";
import { LockIcon } from "../icons";

/**
 * Vertical 2:3 cover (or generated art). Locked and drip modules stay visible, dimmed, with a lock and a chip; the link opens the
 * module page, which explains the lock (checkout button or countdown). The title sits under the cover,
 * since not every product bakes it into the art.
 */
export function ModulePoster({ locale, module: m, now }: { locale: Locale; module: HomeModule; now: Date }) {
  const title = m.title ?? t(locale, "item.comingSoon");
  const open = m.access.state === "open";
  const status =
    m.access.state === "locked" ? t(locale, "locked.label")
    : m.access.state === "drip" ? dripCountdown(locale, m.access.opensAt, now).text
    : m.progress.total > 0 ? t(locale, "module.progress", { done: m.progress.done, total: m.progress.total })
    : null;
  const pct = m.progress.total ? Math.round((m.progress.done / m.progress.total) * 100) : 0;
  return (
    <Link href={m.kind === "trail" ? "/trilha" : `/modulo/${m.id}`} className={cn("group block rounded-2xl", focusRing)}>
      <span className="relative block aspect-[2/3] overflow-hidden rounded-2xl border border-foreground/10 bg-surface">
        {m.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed R2 URL, must not go through the optimizer cache.
          <img
            src={m.coverUrl}
            alt=""
            loading="lazy"
            className={cn(
              "size-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]",
              !open && "brightness-[.6] saturate-[.7]",
            )}
          />
        ) : (
          <PosterArt title={title} kind={t(locale, kindKey(m.kind))} />
        )}
        {!open && (
          <>
            {/* Bottom fade keeps the chip readable on any cover. */}
            {m.coverUrl && <span aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-background/90 to-transparent" />}
            <span aria-hidden className="absolute top-2.5 right-2.5 grid size-9 place-items-center rounded-full bg-background/75 text-foreground backdrop-blur-sm">
              <LockIcon />
            </span>
          </>
        )}
        {!open && (
          <span
            aria-hidden
            className={cn(
              "absolute inset-x-2.5 bottom-3 rounded-full px-2 py-1.5 text-center text-xs font-semibold",
              m.access.state === "drip" ? "bg-background/85 text-foreground ring-1 ring-accent/60" : "bg-accent text-background",
            )}
          >
            {m.access.state === "drip" ? status : t(locale, "poster.unlock")}
          </span>
        )}
        {open && m.progress.total > 0 && (
          <span aria-hidden className="absolute inset-x-3 bottom-3 h-1.5 overflow-hidden rounded-full bg-foreground/25">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>
      <span className={cn("mt-2 line-clamp-2 block text-sm leading-snug font-medium md:text-base", !open && "text-foreground/80")}>{title}</span>
      {status && <span className="sr-only">. {status}</span>}
    </Link>
  );
}

const kindKey = (kind: string) =>
  kind === "bonus" ? "catalog.kind.bonus" : kind === "trail" ? "catalog.kind.trail" : kind === "monthly" ? "catalog.kind.monthly" : "catalog.kind.standard";

/** Stand-in cover for modules without art: theme-colored gradient with the kind and title, so no card looks empty. */
function PosterArt({ title, kind }: { title: string; kind: string }) {
  return (
    <span
      aria-hidden
      className="flex size-full flex-col justify-between p-4 pb-14 text-foreground"
      style={{
        background:
          "radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--accent) 55%, transparent), transparent 60%)," +
          "linear-gradient(160deg, color-mix(in srgb, var(--accent) 25%, var(--surface)), var(--surface) 70%)",
      }}
    >
      <span className="w-fit rounded-full bg-background/40 px-2.5 py-1 text-[11px] font-semibold tracking-wide uppercase">{kind}</span>
      <span className="font-heading text-2xl leading-tight text-balance md:text-3xl">{title}</span>
    </span>
  );
}

/** One home section: title and a wrapping grid of covers (2 columns on phones up to 5 on wide screens). */
export function ModuleRow({ locale, title, modules, now }: {
  locale: Locale;
  title: string | null;
  modules: HomeModule[];
  now: Date;
}) {
  const heading = title ?? t(locale, "home.otherSection");
  return (
    <section aria-label={heading} className="grid gap-3">
      <h2 className="font-heading text-xl uppercase md:text-2xl">{heading}</h2>
      <ul className={posterGrid}>
        {modules.map((m) => <li key={m.id}><ModulePoster locale={locale} module={m} now={now} /></li>)}
      </ul>
    </section>
  );
}

export const posterGrid = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-x-4 lg:grid-cols-4 2xl:grid-cols-5";
