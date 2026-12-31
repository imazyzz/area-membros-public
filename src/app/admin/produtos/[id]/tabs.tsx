import Link from "next/link";
import { type Locale, t } from "@/i18n";
import { cn, focusRing } from "@/lib/utils";

const TABS = [["", "products.tabDetails"], ["/banners", "products.tabBanners"], ["/conteudo", "products.tabContent"], ["/ofertas", "products.tabOffers"], ["/popup", "products.tabPopup"], ["/notificacoes", "products.tabNotifications"]] as const;

/** Segmented links between the product's admin pages. */
export function ProductTabs({ locale, productId, current }: { locale: Locale; productId: string; current: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label={t(locale, "products.sections")} className="flex w-fit gap-1 rounded-lg border border-foreground/10 bg-surface p-1">
      {TABS.map(([path, key]) => (
        <Link
          key={path}
          href={`/admin/produtos/${productId}${path}`}
          aria-current={path === current ? "page" : undefined}
          className={cn("inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium text-foreground/70 hover:text-foreground",
            path === current && "bg-foreground/5 text-foreground", focusRing)}
        >
          {t(locale, key)}
        </Link>
      ))}
    </nav>
  );
}
