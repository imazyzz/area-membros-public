import Link from "next/link";
import { notFound } from "next/navigation";
import { ItemsEditor } from "@/components/admin/ItemsEditor";
import { ModuleEditor } from "@/components/admin/ModuleEditor";
import { PageHeader, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, pick, t } from "@/i18n";
import { getAdminModule } from "@/server/admin/catalog-read";
import { requireAdmin } from "@/server/session";

export default async function ModuleAdminPage({ params }: PageProps<"/admin/produtos/[id]/conteudo/[moduleId]">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const { id, moduleId } = await params;
  const data = await getAdminModule(moduleId);
  // The module must belong to the product in the URL.
  if (!data || data.module.productId !== id) notFound();
  const { module: m } = data;
  return (
    <>
      <Link href={`/admin/produtos/${id}/conteudo`} className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.tabContent")}</Link>
      <PageHeader title={pick(locale, m.title) ?? t(locale, "item.comingSoon")} />
      <ModuleEditor
        locale={locale}
        productId={id}
        module={{
          id: m.id, title: m.title, description: m.description, kind: m.kind, sectionId: m.sectionId,
          releasedAt: m.releasedAt?.toISOString() ?? null, dripDays: m.dripDays,
        }}
        coverUrl={data.coverUrl}
        sections={data.sections.map((s) => ({ id: s.id, title: s.title }))}
        offerables={data.offerables}
        linkedOfferableIds={data.linkedOfferableIds}
      />
      <ItemsEditor
        locale={locale}
        productId={id}
        moduleId={m.id}
        items={data.items.map((i) => ({ id: i.id, type: i.type, title: i.title, files: i.files.map((f) => ({ locale: f.locale, r2Key: f.r2Key, videoUrl: f.videoUrl, externalUrl: f.externalUrl })) }))}
      />
    </>
  );
}
