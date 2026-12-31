import Form from "next/form";
import Link from "next/link";
import { SubmitButton } from "@/components/buttons";
import { Badge, Empty, PageHeader, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { searchPeople } from "@/server/admin/people-read";
import { requireAdmin } from "@/server/session";

export default async function PeoplePage({ searchParams }: PageProps<"/admin/pessoas">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  const people = await searchPeople(q);
  return (
    <>
      <PageHeader title={t(locale, "people.title")}>
        <Link href="/admin/pessoas/nova" className={ui.primary}>{t(locale, "people.new")}</Link>
      </PageHeader>
      <Form action="/admin/pessoas" className="flex flex-wrap items-end gap-2">
        <label className={`${ui.label} min-w-64 flex-1 sm:max-w-sm`}>{t(locale, "people.search")}
          <input name="q" type="search" defaultValue={q} minLength={2} className={ui.input} />
        </label>
        <SubmitButton className={ui.button}>{t(locale, "people.searchButton")}</SubmitButton>
      </Form>
      {q && q.length < 2 && <p className={ui.muted}>{t(locale, "people.minChars")}</p>}
      <Panel flush>
        {people.length ? (
          <Table heads={[t(locale, "people.name"), t(locale, "people.email"), t(locale, "people.col.status")]}>
            {people.map((p) => (
              <tr key={p.id} className="hover:bg-foreground/[0.02]">
                <td className={ui.td}><Link href={`/admin/pessoas/${p.id}`} className={ui.link}>{p.name}</Link></td>
                <td className={`${ui.td} text-foreground/70`}>{p.email}</td>
                <td className={ui.td}>{p.blockedAt && <Badge tone="danger">{t(locale, "people.blocked")}</Badge>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, q.length >= 2 ? "people.none" : "people.empty")}</Empty>}
      </Panel>
    </>
  );
}
