// The snapshot's shape, its parser and the one date sum the model needs. Which group each protocol
// lands in (dashboard/refit.js groupOf) follows the snapshot's own rule (input/README.md).

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** Parse and check the snapshot; a malformed file stops the run with a reason. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) throw new Error('snapshot: protocols and watchlist must be arrays');
  if (typeof raw.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) throw new Error('snapshot: as_of must be YYYY-MM-DD');
  const slugs = new Set(raw.protocols.map((p) => p.slug));
  for (const s of raw.watchlist) if (!slugs.has(s)) throw new Error(`snapshot: watchlist names ${s}, which protocols does not hold`);
  for (const p of raw.protocols) {
    if (typeof p.tvl_usd !== 'number' || !(p.tvl_usd > 0)) throw new Error(`snapshot: ${p.slug} has no positive tvl_usd`);
    if (!Array.isArray(p.chains)) p.chains = [];
  }
  return raw;
}

/** Days from listed_at to as_of; null when DefiLlama gives no listing day. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const d = (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(d) ? Math.max(0, Math.round(d)) : null;
}
