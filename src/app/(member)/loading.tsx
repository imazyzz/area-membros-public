import { LOCALES, t } from "@/i18n";

// Route fallback: navigation swaps to this at once instead of freezing on the old page.
// shortcut: label in the default locale (no session read here), pass the member locale if the label ever differs.
export default function Loading() {
  return (
    <div role="status" className="grid gap-6 motion-safe:animate-pulse">
      <span className="sr-only">{t(LOCALES[0], "app.loading")}</span>
      <div aria-hidden className="h-8 w-56 rounded-lg bg-foreground/10" />
      <div aria-hidden className="aspect-[39/10] w-full rounded-2xl bg-foreground/10" />
      <div aria-hidden className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => <div key={i} className="aspect-[2/3] rounded-xl bg-foreground/10" />)}
      </div>
    </div>
  );
}
