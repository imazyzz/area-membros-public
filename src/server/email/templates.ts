import { t, type Locale } from "@/i18n";
import type { Product } from "@/server/product";

export type EmailKind = "welcome" | "reset" | "new_content";
export type RenderedEmail = { subject: string; html: string; text: string };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export function renderEmail(
  kind: EmailKind,
  input: { locale: Locale; product: Product; link: string; name: string; host: string },
): RenderedEmail {
  const { locale, product, link, name, host } = input;
  const { accent, background, text: color } = product.theme;
  const vars = { name, product: product.name };
  const heading = t(locale, `email.${kind}.heading`, vars);
  const body = t(locale, `email.${kind}.body`, vars);
  const cta = t(locale, `email.${kind}.cta`);
  const logo = `https://${host}/api/brand/${product.slug}/logo`;
  const e = escapeHtml;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:24px;background:${e(background)};color:${e(color)};font-family:Arial,Helvetica,sans-serif;">
<div style="max-width:520px;margin:0 auto;">
${product.slug ? `<img src="${e(logo)}" alt="${e(product.name)}" height="40" style="display:block;margin-bottom:24px;">` : ""}
<h1 style="font-size:22px;margin:0 0 16px;">${e(heading)}</h1>
<p style="font-size:16px;line-height:1.5;margin:0 0 24px;">${e(body)}</p>
<p style="margin:0 0 24px;"><a href="${e(link)}" style="display:inline-block;padding:12px 24px;background:${e(accent)};color:${e(background)};text-decoration:none;border-radius:6px;font-weight:bold;">${e(cta)}</a></p>
<p style="font-size:13px;line-height:1.5;word-break:break-all;margin:0;">${e(link)}</p>
</div></body></html>`;
  return { subject: t(locale, `email.${kind}.subject`), html, text: `${heading}\n\n${body}\n\n${cta}: ${link}\n` };
}
