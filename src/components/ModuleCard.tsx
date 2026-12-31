import Link from "next/link";
import { type Locale, t } from "@/i18n";
import { dripCountdown } from "@/lib/countdown";
import { focusRing } from "@/lib/utils";
import type { CatalogModule } from "@/server/access/catalog";
import { LockIcon } from "./icons";
import { LockedCard } from "./LockedCard";

const card = "flex min-h-20 items-center gap-3.5 rounded-[20px] border border-foreground/10 bg-surface p-3 pr-4";

/** Home card: open (cover + link), drip (countdown dots) or locked (LockedCard). */
export function ModuleCard({ locale, module: m, coverUrl, now }: {
  locale: Locale;
  module: CatalogModule;
  coverUrl: string | null;
  now: Date;
}) {
  const title = m.title ?? t(locale, "item.comingSoon");
  if (m.access.state === "locked") {
    return <LockedCard locale={locale} title={m.title} description={m.description} checkoutUrl={m.checkoutUrl} />;
  }
  if (m.access.state === "drip") {
    const { days, text } = dripCountdown(locale, m.access.opensAt, now);
    const total = m.dripDays ? m.dripDays - 1 : 0;
    return (
      <div className="grid gap-3 rounded-[20px] border border-accent/45 bg-surface p-3 pr-4">
        <div className="flex items-center gap-3.5">
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-foreground/5 text-accent"><LockIcon /></span>
          <div className="grid min-w-0 gap-0.5">
            <h2 className="font-heading text-xl leading-tight">{title}</h2>
            <p className="text-sm">{text}</p>
          </div>
        </div>
        {total > 0 && (
          <ol aria-hidden className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
            {Array.from({ length: total }, (_, i) => (
              <li key={i} className={`h-2 rounded-full ${i < m.dripDays! - days ? "bg-accent" : "bg-foreground/10"}`} />
            ))}
          </ol>
        )}
      </div>
    );
  }
  return (
    <Link href={m.kind === "trail" ? "/trilha" : `/modulo/${m.id}`} className={`${card} ${focusRing}`}>
      <span
        aria-hidden
        className="size-14 shrink-0 rounded-xl bg-foreground/5 bg-cover bg-center"
        style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined}
      />
      <span className="grid min-w-0 gap-0.5">
        {m.dripDays ? <span className="text-xs font-semibold tracking-wide text-accent uppercase">{t(locale, "bonus.unlocked")}</span> : null}
        <span className="font-heading text-xl leading-tight">{title}</span>
        {m.description && <span className="text-sm text-foreground/70">{m.description}</span>}
      </span>
    </Link>
  );
}
