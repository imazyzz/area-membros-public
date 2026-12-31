export type SharingLog = { userId: string; ip: string; country: string | null; userAgent: string; createdAt: Date };
export type SharingReason = "devices" | "ips" | "countries";
export type SharingFlag = { userId: string; devices: number; ips: number; countries: number; reasons: SharingReason[] };

/** Sharing thresholds live here only: tune the numbers, nothing else reads literals. Flagged when a count is > its max within windowHours. */
export const SHARING_RULES = { windowHours: 72, maxDevices: 3, maxIps: 4, maxCountries: 1 };

/** Pure: per user, distinct devices (userAgent), IPs ('unknown' ignored) and countries (null ignored) inside the window. */
export function flagSharing(logs: SharingLog[], rules = SHARING_RULES, now: Date = new Date()): SharingFlag[] {
  const since = now.getTime() - rules.windowHours * 3600_000;
  const by = new Map<string, { d: Set<string>; i: Set<string>; c: Set<string> }>();
  for (const l of logs) {
    const at = l.createdAt.getTime();
    if (at < since || at > now.getTime()) continue;
    const e = by.get(l.userId) ?? { d: new Set(), i: new Set(), c: new Set() };
    e.d.add(l.userAgent);
    if (l.ip !== "unknown") e.i.add(l.ip);
    if (l.country) e.c.add(l.country);
    by.set(l.userId, e);
  }
  const out: SharingFlag[] = [];
  for (const [userId, e] of by) {
    const reasons: SharingReason[] = [];
    if (e.d.size > rules.maxDevices) reasons.push("devices");
    if (e.i.size > rules.maxIps) reasons.push("ips");
    if (e.c.size > rules.maxCountries) reasons.push("countries");
    if (reasons.length) out.push({ userId, devices: e.d.size, ips: e.i.size, countries: e.c.size, reasons });
  }
  return out;
}
