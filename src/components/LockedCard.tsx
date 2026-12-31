import { type Locale, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { LockIcon } from "./icons";

/** Module outside the member's access: neutral copy, no price or urgency; button only when a checkout exists. */
export function LockedCard({ locale, title, description, checkoutUrl }: {
  locale: Locale;
  title: string | null;
  description: string | null;
  checkoutUrl: string | null;
}) {
  return (
    <div className="grid gap-3 rounded-[20px] border border-foreground/10 bg-surface p-3 pr-4">
      <div className="flex items-center gap-3.5">
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-foreground/5 text-accent"><LockIcon /></span>
        <div className="grid min-w-0 gap-0.5">
          <h2 className="font-heading text-xl leading-tight">{title ?? t(locale, "item.comingSoon")}</h2>
          <p className="text-sm text-foreground/70">{t(locale, "locked.label")}</p>
        </div>
      </div>
      {description && <p className="text-[15px] text-foreground/70">{description}</p>}
      {checkoutUrl && (
        <a
          href={checkoutUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex min-h-12 items-center justify-self-start rounded-full bg-accent px-5 font-semibold text-background ${focusRing}`}
        >
          {t(locale, "locked.cta")}
          <span className="sr-only"> ({t(locale, "item.newTab")})</span>
        </a>
      )}
    </div>
  );
}
