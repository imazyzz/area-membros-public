import { notFound } from "next/navigation";
import { ItemList } from "@/components/ItemList";
import { ModuleCard } from "@/components/ModuleCard";
import { t } from "@/i18n";
import { getMemberCatalog } from "@/server/access";
import { withCovers } from "@/server/catalog-home";
import { getProgress } from "@/server/progress-read";
import { requireMember } from "@/server/session";
import { BackLink } from "../../back-link";

export default async function ModulePage({ params }: PageProps<"/modulo/[id]">) {
  const { id } = await params;
  const { user, product, locale } = await requireMember();
  const mod = (await getMemberCatalog(user.id, product.id, locale)).find((m) => m.id === id);
  if (!mod) notFound();
  if (mod.access.state !== "open") {
    return (
      <div className="grid gap-4">
        <BackLink locale={locale} />
        <ModuleCard locale={locale} module={mod} coverUrl={null} now={new Date()} />
      </div>
    );
  }
  const [progress, [withCover]] = await Promise.all([getProgress(user.id, mod.items.map((i) => i.id)), withCovers([mod])]);
  const coverUrl = withCover?.coverUrl;
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,14rem)_1fr] md:items-start lg:grid-cols-[minmax(0,16rem)_1fr] lg:gap-10">
      <div className="md:col-span-2"><BackLink locale={locale} /></div>
      {coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed R2 URL.
        <img src={coverUrl} alt="" className="hidden aspect-[2/3] w-full rounded-2xl border border-foreground/10 object-cover md:block" />
      )}
      <div className={`grid gap-4 ${coverUrl ? "" : "md:col-span-2"}`}>
        <h1 className="font-heading text-3xl">{mod.title ?? t(locale, "item.comingSoon")}</h1>
        {mod.description && <p className="text-foreground/70">{mod.description}</p>}
        {mod.progress.total > 0 && (
          <p className="text-sm text-foreground/70">{t(locale, "module.progress", { done: mod.progress.done, total: mod.progress.total })}</p>
        )}
        <ItemList locale={locale} items={mod.items} progress={progress} />
      </div>
    </div>
  );
}
