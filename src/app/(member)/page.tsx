import Link from "next/link";
import { BannerCarousel } from "@/components/member/BannerCarousel";
import { ModuleRow } from "@/components/member/ModulePoster";
import { type OpenDialog, OpenDialogs } from "@/components/member/OpenDialogs";
import { t } from "@/i18n";
import { dripCountdown } from "@/lib/countdown";
import { cn, focusRing } from "@/lib/utils";
import { getHomePopup, getMemberHome } from "@/server/catalog-home";
import { requireMember } from "@/server/session";

const tab = `inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-medium ${focusRing}`;

export default async function MemberHome({ searchParams }: PageProps<"/">) {
  const { user, product, locale } = await requireMember();
  const onlyAvailable = (await searchParams).ver === "disponiveis";
  const [{ banners, sections, upcoming }, popup] = await Promise.all([
    getMemberHome(user.id, product.id, locale, onlyAvailable),
    getHomePopup(product.popup, locale),
  ]);
  const now = new Date();
  const dialogs: OpenDialog[] = [];
  if (upcoming.length) {
    dialogs.push({
      id: `bonus:${upcoming.map((m) => m.id).join(",")}`,
      title: t(locale, "bonus.title"),
      body: t(locale, "bonus.intro"),
      imageUrl: null,
      list: upcoming.map((m) => `${m.title ?? t(locale, "item.comingSoon")} · ${dripCountdown(locale, m.opensAt, now).text}`),
      action: { label: t(locale, "bonus.ok"), href: null },
    });
  }
  if (popup) {
    dialogs.push({
      id: `popup:${popup.version}`,
      title: popup.title,
      body: popup.body,
      imageUrl: popup.imageUrl,
      list: [],
      action: popup.href && popup.ctaLabel ? { label: popup.ctaLabel, href: popup.href } : { label: popup.ctaLabel ?? t(locale, "bonus.ok"), href: null },
    });
  }
  return (
    <div className="grid gap-8 md:gap-10">
      <h1 className="sr-only">{t(locale, "home.title")}</h1>
      <OpenDialogs dialogs={dialogs} labels={{ close: t(locale, "dialog.close"), newTab: t(locale, "item.newTab") }} />
      <BannerCarousel
        banners={banners}
        labels={{
          region: t(locale, "banner.label"), prev: t(locale, "banner.prev"), next: t(locale, "banner.next"),
          goTo: t(locale, "banner.goTo"), newTab: t(locale, "item.newTab"),
        }}
      />
      <nav aria-label={t(locale, "home.filter")} className="flex justify-between gap-2">
        {([[false, "/", "nav.home"], [true, "/?ver=disponiveis", "home.available"]] as const).map(([value, href, key]) => (
          <Link
            key={href}
            href={href}
            aria-current={value === onlyAvailable ? "page" : undefined}
            className={cn(tab, value === onlyAvailable ? "bg-accent text-background" : "bg-surface text-foreground/80 hover:text-foreground")}
          >
            {t(locale, key)}
          </Link>
        ))}
      </nav>
      {sections.length === 0 && <p className="text-foreground/70">{t(locale, onlyAvailable ? "home.emptyAvailable" : "home.empty")}</p>}
      {sections.map((sec) => (
        <ModuleRow key={sec.id ?? "other"} locale={locale} title={sec.title} modules={sec.modules} now={now} />
      ))}
    </div>
  );
}
