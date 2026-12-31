import { TwoFactorSettings } from "@/components/TwoFactorSettings";
import { t } from "@/i18n";
import { requireMember } from "@/server/session";
import { BackLink } from "../../back-link";

export default async function SecurityPage() {
  const { user, locale } = await requireMember();
  return (
    <div className="grid gap-4">
      <BackLink locale={locale} />
      <h1 className="font-heading text-3xl">{t(locale, "security.title")}</h1>
      {/* UI hint only; the auth hook refuses an admin's disable request on the server. */}
      <TwoFactorSettings locale={locale} enabled={user.twoFactorEnabled ?? false} isAdmin={user.role === "admin"} />
    </div>
  );
}
