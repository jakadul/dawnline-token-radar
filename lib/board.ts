// From the snapshot to the two files the grader and the page read. The fits live in dashboard/refit.js and
// the row model in dashboard/model.js, so the page runs the same code: board.json holds the ranked rows
// with their farm steps; data.js holds every protocol's snapshot fields, the coefficients written here
// and the board's ranks and values, which the page refits and recomputes and holds side by side.

import { createRequire } from 'node:module';
import type { Snapshot } from './groups.ts';
import { ageDays } from './groups.ts';

const need = createRequire(import.meta.url);
const Dawn = need('../dashboard/model.js');
const Fit = need('../dashboard/refit.js');

/** The plan settings the board is written at; the page's sliders start from these. */
export const SETTINGS = { dropShare: 0.1, tbill: 0.04, rate: 25, holdDays: 84, deposit: 0 };
const RANKED = ['watch', 'early', 'offlist'];

export interface BoardRow {
  slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[];
  lane: string; launch_value_usd: number; launch_odds: number; range_p25_usd: number; range_p75_usd: number;
  verdict: string; deposit_usd: number; net_usd: number; net_per_hour_usd: number;
}

/** FNV-1a over "slug:value;" in rank order; the page computes it again from its own numbers. */
export function checksum(pairs: [string, number][]): string {
  let h = 0x811c9dc5;
  for (const [s, v] of pairs) for (const ch of `${s}:${v};`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function buildRadar(s: Snapshot) {
  const watch: Record<string, number> = {};
  for (const w of s.watchlist) watch[w] = 1;
  const rows = s.protocols.map((p) => {
    const symbol = p.symbol ?? p.gecko_id;
    const r = { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl: p.tvl_usd, c7: p.change_7d,
      age: ageDays(s.as_of, p.listed_at), listed: p.listed_at, mcap: p.mcap_usd, symbol, group: '' };
    r.group = Fit.groupOf(r, watch, s.floor_usd);
    return r;
  });
  const { M } = Fit.fitAll(rows);

  const ranked = rows.filter((r) => RANKED.includes(r.group)).map((r) => {
    const v = Dawn.impliedValue(r, M);
    return { r, v, plan: Dawn.farmPlan(r, v, SETTINGS) };
  });
  ranked.sort((a, b) => b.v.implied - a.v.implied || (a.r.slug < b.r.slug ? -1 : 1));

  const floor = '$' + Math.round(s.floor_usd / 1e6) + 'M';
  const lane = (g: string) => (g === 'watch' ? 'watchlist' : g === 'early' ? 'early, under ' + floor : 'off-list, parent recorded');
  const board: BoardRow[] = ranked.map(({ r, v, plan }, i) => ({
    slug: r.slug, name: r.name, rank: i + 1, implied_value_usd: v.implied, farm_steps: plan.steps.map(Dawn.stepLine),
    lane: lane(r.group), launch_value_usd: Math.round(v.launch), launch_odds: Fit.round(v.odds, 4),
    range_p25_usd: Math.round(v.p25), range_p75_usd: Math.round(v.p75), verdict: plan.verdict,
    deposit_usd: plan.deposit, net_usd: Fit.round(plan.net, 2), net_per_hour_usd: Fit.round(plan.perHour, 2),
  }));

  const data = {
    meta: { as_of: s.as_of, source: s.source, floor: s.floor_usd, protocols: rows.length, watchlist: s.watchlist, settings: SETTINGS },
    M,
    labels: {
      watch: 'Ranked · watchlist', early: 'Ranked · early, under ' + floor, offlist: 'Ranked · off-list, over ' + floor,
      comp: 'Token trades · priced comparable', product: 'Token trades · product of a priced token', nocap: 'Token recorded · no market cap',
      bridge: 'Set aside · bridge', staked: 'Set aside · liquid / restaked form', exchange: 'Set aside · exchange', versioned: 'Set aside · versioned or wrapped name',
    },
    // Every protocol's snapshot fields, in snapshot order: slug, name, category, chains, tvl, 7d, age, listed, mcap, symbol.
    all: rows.map((r) => [r.slug, r.name, r.category, r.chains, r.tvl, r.c7, r.age, r.listed, r.mcap, r.symbol]),
    board: board.map((b) => [b.slug, b.rank, b.implied_value_usd]),
    checksum: checksum(board.map((b) => [b.slug, b.implied_value_usd])),
    total: board.reduce((t, b) => t + b.implied_value_usd, 0),
  };
  const groups: Record<string, number> = {};
  for (const r of rows) groups[r.group] = (groups[r.group] ?? 0) + 1;
  return { board, data, groups };
}

/** What the gate would refuse in this board, or null: the scorer's own checks, run before writing. */
export function boardIssue(board: BoardRow[], s: Snapshot): string | null {
  const slugs = new Set(s.protocols.map((p) => p.slug));
  if (board.length < 100 || board.length > 4000) return `${board.length} rows, not 100 to 4,000`;
  const seen = new Set<string>();
  for (const [i, b] of board.entries()) {
    if (!slugs.has(b.slug) || seen.has(b.slug)) return `row ${i}: slug ${b.slug} unknown or repeated`;
    seen.add(b.slug);
    if (b.rank !== i + 1) return `row ${i}: rank ${b.rank}`;
    if (!Number.isInteger(b.implied_value_usd) || b.implied_value_usd < 1 || b.implied_value_usd > 1e14) return `row ${i}: implied ${b.implied_value_usd}`;
    if (i > 0 && b.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i}: value rises with rank`;
    if (b.farm_steps.length < 3 || b.farm_steps.length > 12) return `row ${i}: ${b.farm_steps.length} farm steps`;
    for (const step of b.farm_steps) if (step.trim().length < 20 || step.trim().length > 600) return `row ${i}: a step of ${step.trim().length} characters`;
  }
  for (const w of s.watchlist) if (!seen.has(w)) return `watchlist ${w} not on the board`;
  if (new Set(board.map((b) => b.implied_value_usd)).size < 2) return 'every implied value is the same';
  return null;
}
