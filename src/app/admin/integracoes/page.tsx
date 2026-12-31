import { PageHeader, Panel } from "@/components/admin/ui";
import { McpRevoke } from "@/components/admin/McpRevoke";
import { LOCALES, t } from "@/i18n";
import { listMcpConnections } from "@/server/mcp/connections";
import { mcpResource } from "@/server/mcp/config";
import { requireAdmin } from "@/server/session";

export default async function IntegrationsPage() {
  await requireAdmin();
  const connections = await listMcpConnections();
  return <>
    <PageHeader title={t(LOCALES[0], "mcp.title")} />
    <Panel>
      <div className="grid gap-4 py-4">
        <p>{t(LOCALES[0], "mcp.connectHint")}</p>
        <code className="break-all rounded bg-foreground/5 p-3">{mcpResource()}</code>
        {connections.length === 0 ? <p>{t(LOCALES[0], "mcp.empty")}</p> : <ul className="grid gap-3">{connections.map((connection) => <li key={connection.id} className="break-all"><strong>{connection.name ?? connection.clientId}</strong><p className="text-sm">{connection.scopes.join(", ")}</p></li>)}</ul>}
        <McpRevoke />
      </div>
    </Panel>
  </>;
}
