"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { MessageKey } from "@/i18n";
import { reprocessWebhook } from "@/server/webhooks";
import type { ProcessResult } from "@/server/commerce";
import { adminAction } from "./action";
import { audit } from "./audit";

export const reprocessWebhookEvent = adminAction(
  z.object({ id: z.uuid() }),
  async (input, { admin }): Promise<ProcessResult | { error: MessageKey }> => {
    const r = await reprocessWebhook(input.id);
    if (r.status === "error" && r.error === "not_found") return { error: "webhook.notFound" };
    await audit(admin.user.id, "reprocess_webhook", null, { eventId: input.id, result: r.status === "ok" ? "ok" : r.error });
    revalidatePath("/admin/webhooks");
    return r;
  },
);
