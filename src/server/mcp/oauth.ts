import "server-only";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { integrationClaims } from "./authorization";
import { MCP_SCOPES, mcpOrigin, mcpResource } from "./config";

export function mcpAuthPlugins() {
  return [
    mcp({
      resource: mcpResource(),
      loginPage: `${mcpOrigin()}/entrar`,
      consentPage: `${mcpOrigin()}/admin/integracoes/autorizar`,
      scopes: MCP_SCOPES,
      clientRegistrationDefaultScopes: MCP_SCOPES,
      clientRegistrationAllowedScopes: MCP_SCOPES,
      // Existing CLI clients use DCR; new clients can discover via CIMD.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
      refreshTokenReuseInterval: 0,
      accessTokenExpiresIn: 900,
      customAccessTokenClaims: ({ user }) => integrationClaims(user?.id),
      postLogin: {
        page: `${mcpOrigin()}/admin/seguranca`,
        consentReferenceId: async ({ user }) => { await integrationClaims(user.id); return undefined; },
        shouldRedirect: async ({ user }) => { await integrationClaims(user.id); return false; },
      },
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ];
}
