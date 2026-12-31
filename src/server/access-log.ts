import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

const NO_COUNTRY = new Set(["XX", "T1"]);
const THROTTLE_MIN = 60;

function country(h: Headers): string | null {
  const c = (h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry"))?.trim().toUpperCase();
  return c && !NO_COUNTRY.has(c) && /^[A-Z]{2}$/.test(c) ? c : null;
}

function city(h: Headers): string | null {
  const raw = h.get("x-vercel-ip-city");
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).slice(0, 128) || null;
  } catch {
    return null;
  }
}

// Cloudflare sits in front, so cf-connecting-ip is trusted first; x-forwarded-for only as fallback.
export function geoFromHeaders(h: Headers): { ip: string; country: string | null; city: string | null } {
  const ip = h.get("cf-connecting-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
  return { ip: ip.slice(0, 64), country: country(h), city: city(h) };
}

/** One row per session per hour; the throttle lives in the INSERT so concurrent requests cannot double-log. */
export async function recordAccess(userId: string, sessionId: string, h: Headers, now = new Date()): Promise<void> {
  const { ip, country: c, city: ci } = geoFromHeaders(h);
  const ua = (h.get("user-agent") ?? "").slice(0, 512);
  const since = new Date(now.getTime() - THROTTLE_MIN * 60_000);
  await getDb().execute(sql`
    insert into access_logs (user_id, session_id, ip, country, city, user_agent, created_at)
    select ${userId}, ${sessionId}, ${ip}, ${c}, ${ci}, ${ua}, ${now}
    where not exists (select 1 from access_logs where user_id = ${userId} and session_id = ${sessionId} and created_at > ${since})`);
}
