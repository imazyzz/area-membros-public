import Link from "next/link";
import { notFound } from "next/navigation";
import { ContentEditor } from "@/components/admin/ContentEditor";
import { PageHeader, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getProductContent } from "@/server/admin/catalog-read";
import { getAdminProduct } from "@/server/admin/products-read";
import { requireAdmin } from "@/server/session";
import { ProductTabs } from "../tabs";

export default async function ContentPage({ params }: PageProps<"/admin/produtos/[id]/conteudo">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const product = await getAdminProduct((await params).id);
  const content = product && (await getProductContent(product.id));
  if (!product || !content) notFound();
  return (
    <>
      <Link href="/admin/produtos" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.title")}</Link>
      <PageHeader title={t(locale, "products.edit", { name: product.name })} />
      <ProductTabs locale={locale} productId={product.id} current="/conteudo" />
      <ContentEditor
        locale={locale}
        productId={product.id}
        sections={content.sections.map((s) => ({ id: s.id, title: s.title }))}
        modules={content.modules}
      />
    </>
  );
}
