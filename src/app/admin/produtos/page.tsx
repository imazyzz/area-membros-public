import Link from "next/link";
import { Empty, PageHeader, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { listProducts } from "@/server/admin/products-read";
import { requireAdmin } from "@/server/session";

export default async function ProductsPage() {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const rows = await listProducts();
  return (
    <>
      <PageHeader title={t(locale, "products.title")} />
      <Panel flush>
        {rows.length ? (
          <Table heads={[t(locale, "products.name"), t(locale, "products.slug"), t(locale, "products.domains")]}>
            {rows.map((p) => (
              <tr key={p.id} className="hover:bg-foreground/[0.02]">
                <td className={ui.td}><Link href={`/admin/produtos/${p.id}`} className={ui.link}>{p.name}</Link></td>
                <td className={`${ui.td} font-mono text-xs text-foreground/70`}>{p.slug}</td>
                <td className={`${ui.td} text-foreground/70`}>{p.hosts.length ? p.hosts.join(", ") : t(locale, "products.noHosts")}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, "products.none")}</Empty>}
      </Panel>
    </>
  );
}
