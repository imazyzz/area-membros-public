import Link from "next/link";
import { notFound } from "next/navigation";
import { BannersEditor } from "@/components/admin/BannersEditor";
import { PageHeader, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getAdminBanners } from "@/server/admin/catalog-read";
import { getAdminProduct } from "@/server/admin/products-read";
import { requireAdmin } from "@/server/session";
import { ProductTabs } from "../tabs";

export default async function BannersPage({ params }: PageProps<"/admin/produtos/[id]/banners">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const product = await getAdminProduct((await params).id);
  if (!product) notFound();
  const banners = await getAdminBanners(product.id);
  return (
    <>
      <Link href="/admin/produtos" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.title")}</Link>
      <PageHeader title={t(locale, "products.edit", { name: product.name })} />
      <ProductTabs locale={locale} productId={product.id} current="/banners" />
      <BannersEditor
        locale={locale}
        productId={product.id}
        banners={banners.map((b) => ({ id: b.id, href: b.href, alt: b.alt, active: b.active, imageUrl: b.imageUrl, mobileImageUrl: b.mobileImageUrl }))}
      />
    </>
  );
}
