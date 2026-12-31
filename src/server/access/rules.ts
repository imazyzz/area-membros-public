export type ModuleKind = "standard" | "monthly" | "trail" | "bonus";

export type ModuleRow = { id: string; kind: string; releasedAt: Date | null; dripDays: number | null };
export type ActiveEntitlement = { offerableId: string | null; moduleId: string | null; startedAt: Date };
export type SubRow = {
  offerableId: string;
  status: string;
  pastDueAt: Date | null;
  accessUntil: Date | null;
};
export type OfferableRow = { id: string; kind: string };

export type ModuleAccess =
  | { state: "open" }
  | { state: "locked"; offerableId: string | null }
  | { state: "drip"; opensAt: Date };

export type AccessInput = {
  now: Date;
  modules: ModuleRow[];
  /** Only status = 'active' entitlements. */
  entitlements: ActiveEntitlement[];
  offerableModules: { offerableId: string; moduleId: string }[];
  /** Kind of each offerable that can appear in offerableModules or monthlyOfferableIds. */
  offerables: OfferableRow[];
  monthlyOfferableIds: string[];
  subscriptions: SubRow[];
};

const DAY_MS = 86_400_000;
const KIND_ORDER = ["main", "upsell", "downsell", "subscription", "orderbump"];

function cheapest(ids: string[], kinds: Map<string, string>): string | null {
  const rank = (id: string) => {
    const i = KIND_ORDER.indexOf(kinds.get(id) ?? "");
    return i === -1 ? KIND_ORDER.length : i;
  };
  return [...ids].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Latest instant up to which released modules stay open; null = no access. Most permissive subscription wins. */
function subscriptionCutoff(subs: SubRow[], monthlyIds: Set<string>): Date | "forever" | null {
  let best: Date | null = null;
  for (const s of subs) {
    if (!monthlyIds.has(s.offerableId)) continue;
    if (s.status === "active") return "forever";
    const cutoff = s.status === "canceled" ? s.accessUntil : s.status === "past_due" ? s.pastDueAt : null;
    if (cutoff && (!best || cutoff > best)) best = cutoff;
  }
  return best;
}

/**
 * Per-module access. A monthly module that is not released yet has no entry (hidden).
 * Drip: opensAt = startedAt + dripDays * 86_400_000 ms of the earliest active entitlement granting it;
 * a module-level (admin) entitlement opens it at once.
 */
export function resolveModuleAccess(input: AccessInput): Map<string, ModuleAccess> {
  const { now, entitlements, subscriptions } = input;
  const kinds = new Map(input.offerables.map((o) => [o.id, o.kind]));
  const monthlyIds = new Set(input.monthlyOfferableIds);
  const cutoff = subscriptionCutoff(subscriptions, monthlyIds);
  const out = new Map<string, ModuleAccess>();

  for (const m of input.modules) {
    const avulso = entitlements.some((e) => e.moduleId === m.id);
    const linked = input.offerableModules.filter((l) => l.moduleId === m.id).map((l) => l.offerableId);

    if (m.kind === "monthly") {
      if (!m.releasedAt || m.releasedAt > now) continue;
      const bySub = cutoff === "forever" || (cutoff !== null && m.releasedAt <= cutoff);
      out.set(m.id, avulso || bySub ? { state: "open" } : { state: "locked", offerableId: cheapest(input.monthlyOfferableIds, kinds) });
      continue;
    }

    if (avulso) {
      out.set(m.id, { state: "open" });
      continue;
    }
    const starts = entitlements
      .filter((e) => e.offerableId !== null && linked.includes(e.offerableId))
      .map((e) => e.startedAt.getTime());
    if (starts.length === 0) {
      out.set(m.id, { state: "locked", offerableId: cheapest(linked, kinds) });
      continue;
    }
    const opensAt = new Date(Math.min(...starts) + (m.dripDays ?? 0) * DAY_MS);
    out.set(m.id, opensAt <= now ? { state: "open" } : { state: "drip", opensAt });
  }
  return out;
}
