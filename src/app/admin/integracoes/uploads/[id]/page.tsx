import { notFound } from "next/navigation";
import { McpAssetUpload } from "@/components/admin/McpAssetUpload";
import { PageHeader } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getMcpAssetUpload } from "@/server/mcp/assets";
import { requireAdmin } from "@/server/session";

export default async function IntegrationUploadPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const locale = isLocale(admin.user.locale) ? admin.user.locale : LOCALES[0];
  const ticket = await getMcpAssetUpload({ ticketId: (await params).id }, admin);
  if (!("ok" in ticket)) notFound();
  return (
    <>
      <PageHeader title={t(locale, "mcp.uploadTitle")} />
      <McpAssetUpload locale={locale} ticket={ticket} />
    </>
  );
}
