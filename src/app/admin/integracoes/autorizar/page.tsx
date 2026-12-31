import { notFound } from "next/navigation";
import { McpConsent } from "@/components/admin/McpConsent";
import { PageHeader, Panel } from "@/components/admin/ui";
import { LOCALES, t } from "@/i18n";
import { getMcpConsent } from "@/server/mcp/connections";
import { requireAdmin } from "@/server/session";

export default async function AuthorizeMcpPage({ searchParams }: PageProps<"/admin/integracoes/autorizar">) {
  await requireAdmin();
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, entry);
  }
  const consent = await getMcpConsent(query.toString());
  if (!consent) notFound();
  return <>
    <PageHeader title={t(LOCALES[0], "mcp.consentTitle")} />
    <Panel>
      <div className="grid gap-4 py-4">
        <p className="break-all font-medium">{consent.name}</p>
        <p className="break-all text-sm">{consent.clientId}</p>
        <p>{t(LOCALES[0], "mcp.redirectLabel")} <strong className="break-all font-mono">{consent.destination}</strong></p>
        {!consent.loopback && <p role="alert" className="font-medium">{t(LOCALES[0], "mcp.redirectWarning", { destination: consent.destination })}</p>}
        <p>{t(LOCALES[0], "mcp.clientNotice")}</p>
        <ul className="list-disc pl-5">{consent.scopes.map((scope) => <li key={scope}>{t(LOCALES[0], scope === "products:write" ? "mcp.scopeWrite" : scope === "products:read" ? "mcp.scopeRead" : "mcp.scopeOffline")}</li>)}</ul>
        <McpConsent query={query.toString()} />
      </div>
    </Panel>
  </>;
}
