import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandUpload, ProductForm } from "@/components/admin/ProductForm";
import { PageHeader, Panel, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getAdminProduct } from "@/server/admin/products-read";
import { requireAdmin } from "@/server/session";
import { ProductTabs } from "./tabs";

export default async function ProductPage({ params }: PageProps<"/admin/produtos/[id]">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const product = await getAdminProduct((await params).id);
  if (!product) notFound();
  const { theme } = product;
  return (
    <>
      <Link href="/admin/produtos" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.title")}</Link>
      <PageHeader title={t(locale, "products.edit", { name: product.name })} />
      <ProductTabs locale={locale} productId={product.id} current="" />
      <ProductForm
        locale={locale}
        product={{
          id: product.id, name: product.name, hosts: product.hosts, emailFrom: product.emailFrom ?? "", replyTo: product.replyTo ?? "",
          accent: theme.accent, background: theme.background, surface: theme.surface, text: theme.text, headingFont: theme.headingFont,
        }}
      />
      <Panel title={t(locale, "products.brand")}>
        <div className="grid gap-6 md:grid-cols-2">
          <BrandUpload locale={locale} productId={product.id} kind="logo" current={theme.logoKey} slug={product.slug} />
          <BrandUpload locale={locale} productId={product.id} kind="favicon" current={theme.faviconKey} slug={product.slug} />
        </div>
      </Panel>
    </>
  );
}
