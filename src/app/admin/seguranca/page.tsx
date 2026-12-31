import { PageHeader, Panel } from "@/components/admin/ui";
import { TwoFactorSettings } from "@/components/TwoFactorSettings";
import { isLocale, LOCALES, t } from "@/i18n";
import { requireAdmin } from "@/server/session";

// Every other admin page redirects here until the admin turns 2FA on.
export default async function AdminSecurityPage() {
  const { user } = await requireAdmin({ setup: true });
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  return (
    <>
      <PageHeader title={t(locale, "security.title")} />
      <Panel className="max-w-xl">
        <TwoFactorSettings locale={locale} enabled={user.twoFactorEnabled ?? false} isAdmin />
      </Panel>
    </>
  );
}
