"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { revokeMcpConnections } from "@/server/mcp/authorization";
import { adminAction } from "./action";

export const revokeIntegrations = adminAction(z.strictObject({}), async (_input, { admin }) => {
  await revokeMcpConnections(admin.user.id);
  revalidatePath("/admin/integracoes");
  return { ok: true } as const;
});
