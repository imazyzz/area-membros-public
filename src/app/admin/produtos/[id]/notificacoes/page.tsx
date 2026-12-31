import Link from "next/link";
import { notFound } from "next/navigation";
import { NotificationForm } from "@/components/admin/NotificationForm";
import { PageHeader, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getPushStatus } from "@/server/admin/notifications-read";
import { getAdminProduct } from "@/server/admin/products-read";
import { requireAdmin } from "@/server/session";
import { ProductTabs } from "../tabs";

export default async function NotificationsPage({ params }: PageProps<"/admin/produtos/[id]/notificacoes">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const product = await getAdminProduct((await params).id);
  if (!product) notFound();
  const status = await getPushStatus(product.id);
  return (
    <>
      <Link href="/admin/produtos" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "products.title")}</Link>
      <PageHeader title={t(locale, "products.edit", { name: product.name })} />
      <ProductTabs locale={locale} productId={product.id} current="/notificacoes" />
      <NotificationForm locale={locale} productId={product.id} {...status} />
    </>
  );
}
