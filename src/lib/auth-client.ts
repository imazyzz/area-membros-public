import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";

// No baseURL: each product host talks to its own /api/auth.
export const authClient = createAuthClient({ plugins: [twoFactorClient(), oauthProviderClient()] });
