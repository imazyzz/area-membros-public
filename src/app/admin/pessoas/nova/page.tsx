import Link from "next/link";
import { NewPersonForm } from "@/components/admin/NewPersonForm";
import { PageHeader, Panel, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { listOfferables } from "@/server/admin/people-read";
import { requireAdmin } from "@/server/session";

export default async function NewPersonPage() {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  return (
    <>
      <Link href="/admin/pessoas" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "people.title")}</Link>
      <PageHeader title={t(locale, "people.new")} />
      <Panel className="max-w-xl">
        <NewPersonForm locale={locale} offerables={await listOfferables()} />
      </Panel>
    </>
  );
}
