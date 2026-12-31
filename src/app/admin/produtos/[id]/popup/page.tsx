import Link from "next/link";
import { notFound } from "next/navigation";
import { PopupEditor } from "@/components/admin/PopupEditor";
import { PageHeader, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getAdminProduct } from "@/server/admin/products-read";
import { signR2Get } from "@/server/r2";
import { requireAdmin } from "@/server/session";
import { ProductTabs } from "../tabs";

export default async function PopupPage({ params }: PageProps<"/admin/produtos/[id]/popup">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const product = await getAdminProduct((await params).id);
  if (!product) notFound();
  const { popup } = product;
  return (
    <>
      <Link href="/admin/produtos" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.title")}</Link>
      <PageHeader title={t(locale, "products.edit", { name: product.name })} />
      <ProductTabs locale={locale} productId={product.id} current="/popup" />
      <PopupEditor
        locale={locale}
        productId={product.id}
        popup={popup && {
          active: popup.active, title: popup.title, body: popup.body, ctaLabel: popup.ctaLabel, href: popup.href,
          imageUrl: popup.imageKey ? await signR2Get(popup.imageKey, 600) : null,
        }}
      />
    </>
  );
}
