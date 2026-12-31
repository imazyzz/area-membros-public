import "server-only";
import { z } from "zod";
import { getCaktoClientId, getCaktoClientSecret } from "@/lib/env";
import { logger } from "@/lib/logger";

const BASE = "https://api.cakto.com.br/public_api";
const TIMEOUT_MS = 8000;
const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive().default(36_000) });
const bodySchema = z.object({ detail: z.string().optional() });

// Module memory: one token per server process (Cakto has no refresh endpoint and rate-limits issuance).
let cached: { token: string; expiresAt: number } | null = null;

let inflight: Promise<string> | null = null;

export const resetCaktoTokenCache = () => {
  cached = null;
  inflight = null;
};

async function fetchToken(): Promise<string> {
  const res = await fetch(`${BASE}/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: getCaktoClientId(), client_secret: getCaktoClientSecret() }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    logger.warn({ status: res.status }, "cakto token request failed");
    throw new Error("cakto_token_failed");
  }
  const parsed = tokenSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new Error("cakto_token_invalid");
  cached = { token: parsed.data.access_token, expiresAt: Date.now() + (parsed.data.expires_in - 60) * 1000 };
  return cached.token;
}

/** Never logs the token, the secret or any response body: status codes only. Concurrent cold callers share one fetch. */
export function caktoToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.token);
  const mine = (inflight ??= fetchToken().finally(() => {
    if (inflight === mine) inflight = null;
  }));
  return mine;
}

export type CancelResult = { ok: true } | { ok: false; status: number; detail: string };

async function postCancel(externalId: string): Promise<{ res: Response; token: string }> {
  const token = await caktoToken();
  const res = await fetch(`${BASE}/subscriptions/${encodeURIComponent(externalId)}/cancel/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { res, token };
}

/** `status: 0` means no HTTP answer (network, timeout, token failure). A 401 retries once with a fresh token. */
export async function caktoCancelSubscription(externalId: string): Promise<CancelResult> {
  try {
    const first = await postCancel(externalId);
    let res = first.res;
    if (res.status === 401) {
      // Drop only the token that failed: another request may already have stored a newer one.
      if (cached?.token === first.token) cached = null;
      res = (await postCancel(externalId)).res;
    }
    if (!res.ok) logger.warn({ status: res.status }, "cakto cancel rejected");
    const body = bodySchema.safeParse(await res.json().catch(() => null));
    if (res.ok) return { ok: true };
    return { ok: false, status: res.status, detail: body.success ? (body.data.detail ?? "") : "" };
  } catch {
    logger.warn("cakto cancel request failed");
    return { ok: false, status: 0, detail: "" };
  }
}

const MAX_PAGES = 10;
const PAGE_SIZE = 100;
const pageSchema = z.object({ next: z.string().nullish(), results: z.array(z.unknown()) });
const offerSchema = z.object({
  id: z.string().min(1), name: z.string(), price: z.number(), product: z.string(),
  currency: z.string().nullish(), type: z.string().nullish(), status: z.string().nullish(),
});
const productSchema = z.object({ id: z.string().min(1), name: z.string() });

export type CaktoOffer = { id: string; name: string; price: number; currency: string; type: string; productName: string };

/** All pages of a list endpoint (bounded); items that do not parse are skipped. A 401 retries once with a fresh token. */
async function listAll<T>(path: string, schema: z.ZodType<T>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const get = async () => {
      const token = await caktoToken();
      return { token, res: await fetch(`${BASE}${path}?limit=${PAGE_SIZE}&page=${page}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) }) };
    };
    const first = await get();
    let res = first.res;
    if (res.status === 401) {
      if (cached?.token === first.token) cached = null;
      res = (await get()).res;
    }
    if (!res.ok) {
      logger.warn({ status: res.status }, "cakto list failed");
      throw new Error("cakto_list_failed");
    }
    const body = pageSchema.safeParse(await res.json().catch(() => null));
    if (!body.success) throw new Error("cakto_list_invalid");
    for (const item of body.data.results) {
      const parsed = schema.safeParse(item);
      if (parsed.success) out.push(parsed.data);
    }
    if (!body.data.next) break;
  }
  return out;
}

/** The account's offers that can still sell (deleted ones are dropped), with their product name. Throws on any API failure. */
export async function caktoListOffers(): Promise<CaktoOffer[]> {
  const [offers, products] = await Promise.all([listAll("/offers/", offerSchema), listAll("/products/", productSchema)]);
  const names = new Map(products.map((p) => [p.id, p.name]));
  return offers
    .filter((o) => o.status !== "deleted")
    .map((o) => ({
      id: o.id, name: o.name, price: o.price, currency: o.currency ?? "BRL", type: o.type ?? "unique",
      productName: names.get(o.product) ?? o.product,
    }))
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.name.localeCompare(b.name));
}
