import "server-only";
import { getAdminHost, getBetterAuthUrl } from "@/lib/env";

export const MCP_SCOPES = ["products:read", "products:write", "offline_access"];

export function mcpOrigin() {
  const host = getAdminHost();
  return host ? `https://${host}` : new URL(getBetterAuthUrl()).origin;
}

export const mcpResource = () => `${mcpOrigin()}/api/mcp`;
