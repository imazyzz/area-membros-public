import "server-only";
import { Resend } from "resend";
import { type Locale } from "@/i18n";
import { getEmailFrom, getResendApiKey } from "@/lib/env";
import type { Product } from "@/server/product";
import { renderEmail, type RenderedEmail } from "./templates";

export type SentEmail = RenderedEmail & { to: string; from: string; replyTo?: string };

// globalThis: the e2e route handler and the webhook handler may be separate module instances in one process.
const sink = globalThis as typeof globalThis & { __sentEmails?: SentEmail[] };
/** Test sink: with NODE_ENV=test or E2E=1 nothing leaves the process. */
export const sentEmails: SentEmail[] = (sink.__sentEmails ??= []);

/** Throws on Resend error; the caller decides. Never log `to` or the link. */
export async function sendEmail(to: string, rendered: RenderedEmail, from: string = getEmailFrom(), replyTo?: string | null): Promise<void> {
  const { NODE_ENV, E2E } = process.env;
  if (NODE_ENV === "test" || (E2E === "1" && NODE_ENV !== "production")) {
    sentEmails.push({ ...rendered, to, from, ...(replyTo ? { replyTo } : {}) });
    if (sentEmails.length > 100) sentEmails.shift();
    return;
  }
  const { error } = await new Resend(getResendApiKey()).emails.send({ from, to, ...rendered, ...(replyTo ? { replyTo } : {}) });
  if (error) throw new Error(`Resend: ${error.name}`);
}

export async function sendPasswordEmail(args: {
  user: { email: string; name: string; locale: Locale };
  kind: "welcome" | "reset";
  link: string;
  product: Product;
  host?: string;
}): Promise<void> {
  const { user, kind, link, product } = args;
  const host = args.host ?? product.hosts[0] ?? "";
  const rendered = renderEmail(kind, { locale: user.locale, product, link, name: user.name, host });
  await sendEmail(user.email, rendered, product.emailFrom ?? getEmailFrom(), product.replyTo);
}
