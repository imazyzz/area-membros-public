import { ui } from "@/components/admin/ui";
import { LOCALES, t } from "@/i18n";

// Route fallback: navigation swaps to this at once instead of freezing on the old page.
// shortcut: label in the default locale (no session read here), pass the admin locale if the label ever differs.
export default function Loading() {
  return (
    <div role="status" className="grid gap-6 motion-safe:animate-pulse">
      <span className="sr-only">{t(LOCALES[0], "app.loading")}</span>
      <div aria-hidden className="h-8 w-48 rounded-lg bg-foreground/10" />
      <div aria-hidden className={`${ui.card} grid gap-3 p-4`}>
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-5 rounded bg-foreground/10" />)}
      </div>
    </div>
  );
}
