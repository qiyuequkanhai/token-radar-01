// Token launch radar model.
//
// Everything is derived from the sealed snapshot's own figures; there is no hand-kept list of names.
// A protocol is a candidate when the snapshot records no token for it (gecko_id and symbol both null).
// Candidates split into two lanes:
//   core     — protocols whose own launch is still ahead of them;
//   adjacent — liquid staking / restaking wrappers: the underlying asset trades, but the wrapper
//              protocol itself may still issue a governance token, so it is kept, discounted, and
//              labelled instead of being mixed silently into the core board.
// Token-live protocols are set aside and counted, never ranked: their launch already happened.
// Wrapped/bridged products, canonical bridges, CEX reserve wallets and versioned redeployments are
// excluded outright — the asset behind them already trades, so there is no launch to farm.
//
// Implied value (probability-weighted, fully-diluted terms):
//
//   implied = TVL
//           x peer multiple      median mcap/TVL of token-live protocols in the same category,
//                                measured from this snapshot and shrunk toward the global median
//           x 1.5                circulating mcap -> fully diluted uplift
//           x launch propensity  how much of that value a token in this category plausibly captures,
//                                and how likely a launch is at all (curators manage other people's
//                                TVL, so their capture is small; perps/DEX/prediction markets live
//                                on points and fee-sharing tokens, so theirs is large)
//           x momentum           7-day TVL change relative to the candidate median, tanh-winsorised
//                                so one +4,000% print cannot buy the board
//           x maturity           a hump over time tracked with no token: too new is unproven, one to
//                                three years is the classic pre-launch window, very old without a
//                                token usually means there will not be one
//           x reach              log of chain count, capped: distribution is worth something, not much
//
// The board ranks by implied value. A separate 0-100 "early score" (momentum, youth, TVL headroom,
// category heat, reach) surfaces small fast growers that implied value alone would bury; the page can
// sort and filter by it, but it never overrides the value ranking.

import { farmPlan } from './farm.ts';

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

export type Lane = 'core' | 'adjacent';

export interface Breakdown {
  peer_multiple: number;
  peer_count: number;
  fdv_uplift: number;
  propensity: number;
  momentum: number;
  maturity: number;
  reach: number;
  chain_overlap: number;
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  lane: Lane;
  watchlist: boolean;
  tvl_usd: number;
  change_7d: number | null;
  chains: string[];
  age_days: number | null;
  early_score: number;
  tier: string;
  confidence: string;
  pool_at_8pct_usd: number;
  capital_band: string;
  weekly_minutes: number;
  horizon_weeks: string;
  thesis: string;
  risks: string[];
  breakdown: Breakdown;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'CEX', 'Restaked BTC', 'Stablecoin Wrapper',
]);
const ADJACENT_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking']);
const WRAPPED_NAME = /\b(wrapped|staked|staking)\b/i;
const VERSION_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE_PREFIX = new Set(['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini']);

// Launch propensity / value capture by category. This is the one judgement table in the model; it is
// printed on the dashboard so a reader can disagree with it in the open.
const PROPENSITY: Record<string, number> = {
  'Prediction Market': 0.95, Derivatives: 0.95, Dexs: 0.9, 'Collateral Markets': 0.9,
  Lending: 0.85, Restaking: 0.85, 'Basis Trading': 0.8, Launchpad: 0.8, 'AI Agents': 0.8,
  'Decentralized AI': 0.8, 'Uncollateralized Lending': 0.8, 'Interest Rate Derivatives': 0.8,
  Yield: 0.75, 'Yield Aggregator': 0.68, 'Liquidity Manager': 0.66, 'Leveraged Farming': 0.68,
  'Onchain Capital Allocator': 0.42, 'Risk Curators': 0.18, RWA: 0.46, CDP: 0.4,
  'Dual-Token Stablecoin': 0.58, 'Stablecoin Issuer': 0.42, 'Stablecoin Wrapper': 0.36,
  Chain: 0.58, Payments: 0.42, Insurance: 0.58, Privacy: 0.68, Indexes: 0.52, Farm: 0.58,
  'Governance Incentives': 0.68, 'Crypto Card Issuer': 0.46, 'OTC Marketplace': 0.56,
  'CDP Manager': 0.52, CeDeFi: 0.46, 'Anchor BTC': 0.46, 'Decentralized BTC': 0.52,
  'Staking Pool': 0.62, 'Liquid Staking': 0.5, 'Liquid Restaking': 0.56, 'Token Locker': 0.56,
};
const DEFAULT_PROPENSITY = 0.52;

// Prior mcap/TVL multiple per category, used as the shrinkage target when a category has few or no
// token-live peers in the snapshot (prediction markets and perps have almost no live peers here, but
// nobody would price them off a lending multiple). Measured peers still dominate as count grows.
const PRIOR_MULTIPLE: Record<string, number> = {
  Dexs: 0.55, Derivatives: 0.5, 'Prediction Market': 0.55, 'Collateral Markets': 0.3,
  Restaking: 0.28, Lending: 0.18, Yield: 0.25, 'Yield Aggregator': 0.2, 'Basis Trading': 0.22,
  'Onchain Capital Allocator': 0.12, 'Risk Curators': 0.07, RWA: 0.2, CDP: 0.12,
  'Liquid Staking': 0.1, 'Liquid Restaking': 0.14, Chain: 0.3, Payments: 0.15,
};
const FDV_UPLIFT = 1.5;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist arrays missing');
  }
  return raw;
}

function laneOf(p: Protocol, watchlist: Set<string>): Lane | 'live' | 'excluded' {
  if (p.gecko_id !== null || p.symbol !== null) return 'live';
  if (watchlist.has(p.slug)) return 'core';
  const cat = p.category ?? '';
  if (EXCLUDED_CATEGORIES.has(cat)) return 'excluded';
  if (WRAPPED_NAME.test(p.name) || VERSION_NAME.test(p.name)) return 'excluded';
  if (EXCHANGE_PREFIX.has(p.name.split(' ')[0] ?? '')) return 'excluded';
  if (ADJACENT_CATEGORIES.has(cat)) return 'adjacent';
  return 'core';
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Peer mcap/TVL multiples measured from the snapshot's own token-live protocols. */
function peerMultiples(protocols: Protocol[]): { global: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratios: number[] = [];
  const perCat = new Map<string, number[]>();
  for (const p of protocols) {
    if (p.mcap_usd === null || p.tvl_usd < 20_000_000) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (r < 0.005 || r > 8) continue;
    ratios.push(r);
    const cat = p.category ?? 'Uncategorised';
    const list = perCat.get(cat) ?? [];
    list.push(r);
    perCat.set(cat, list);
  }
  const global = ratios.length ? median(ratios) : 0.25;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [cat, list] of perCat) {
    // Shrink thin categories toward their prior (global median when no prior is stated);
    // four phantom peers of prior weight.
    const prior = PRIOR_MULTIPLE[cat] ?? global;
    const shrunk = (list.length * median(list) + 4 * prior) / (list.length + 4);
    byCategory.set(cat, { multiple: clamp(shrunk, 0.03, 0.95), peers: list.length });
  }
  return { global, byCategory };
}

function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${p.listed_at}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : null;
}

/** Hump over time tracked with no token: unproven when new, prime at 1-3 years, stale after ~4. */
function maturityFactor(age: number | null): number {
  if (age === null) return 0.9;
  if (age < 60) return 0.62;
  if (age < 180) return 0.85;
  if (age < 365) return 1.05;
  if (age < 1095) return 1.14;
  if (age < 1460) return 0.94;
  return 0.72;
}

function capitalBand(tvl: number): string {
  if (tvl >= 500_000_000) return '$2,500-$10,000';
  if (tvl >= 100_000_000) return '$1,000-$5,000';
  if (tvl >= 30_000_000) return '$500-$2,500';
  return '$250-$1,000';
}

function thesisFor(p: Protocol, lane: Lane, excess: number | null, age: number | null): string {
  const bits: string[] = [];
  bits.push(`${p.category ?? 'Uncategorised'} at $${(p.tvl_usd / 1e6).toFixed(p.tvl_usd >= 1e9 ? 2 : 0)}${p.tvl_usd >= 1e9 ? 'B' : 'M'} TVL with no token recorded`);
  if (excess !== null && excess > 6) bits.push(`growing ${excess.toFixed(1)}pts faster than the candidate median this week`);
  else if (excess !== null && excess < -6) bits.push(`shrinking ${Math.abs(excess).toFixed(1)}pts faster than the candidate median — momentum is the discount`);
  if (age !== null && age >= 365 && age < 1095) bits.push(`${(age / 365).toFixed(1)} years tracked tokenless, inside the classic pre-launch window`);
  else if (age !== null && age < 180) bits.push(`only ${age} days tracked — early, unproven, cheap to be first`);
  else if (age !== null && age >= 1460) bits.push(`${(age / 365).toFixed(1)} years without a token cuts both ways`);
  if (p.chains.length >= 6) bits.push(`live on ${p.chains.length} chains, so distribution is already built`);
  if (lane === 'adjacent') bits.push('adjacent lane: the staked asset trades, the protocol token may not exist yet');
  return bits.join('; ') + '.';
}

function risksFor(p: Protocol, lane: Lane): string[] {
  const risks = ['No token is recorded — a launch is a possibility, never a promise; farm only size you can leave parked.'];
  if (p.change_7d !== null && Math.abs(p.change_7d) > 25) risks.push(`TVL moved ${p.change_7d.toFixed(1)}% in 7 days: flows this jumpy can be one whale or one incentive epoch.`);
  if (p.tvl_usd < 30_000_000) risks.push('Small TVL means thin exit liquidity and higher contract risk; cap position size accordingly.');
  if (lane === 'adjacent') risks.push('Wrapper economics: value may accrue to the underlying asset, not to a future governance token.');
  if ((p.category ?? '') === 'Risk Curators') risks.push('TVL is third-party capital under management, not protocol-owned; token capture is modelled as small for a reason.');
  if ((p.category ?? '') === 'RWA') risks.push('RWA products often gate access behind KYC and jurisdiction rules; check eligibility before depositing.');
  return risks.slice(0, 3);
}

export interface Radar {
  meta: Record<string, unknown>;
  rows: Row[];
  methodology: Record<string, unknown>;
  live: { count: number; examples: { name: string; symbol: string | null; tvl_usd: number }[] };
}

export function buildRadar(snapshot: Snapshot): { board: Row[]; radar: Radar } {
  const watchlist = new Set(snapshot.watchlist);
  const lanes = new Map<string, Lane | 'live' | 'excluded'>();
  for (const p of snapshot.protocols) lanes.set(p.slug, laneOf(p, watchlist));
  const candidates = snapshot.protocols.filter((p) => lanes.get(p.slug) === 'core' || lanes.get(p.slug) === 'adjacent');
  const live = snapshot.protocols.filter((p) => lanes.get(p.slug) === 'live');
  const excluded = snapshot.protocols.filter((p) => lanes.get(p.slug) === 'excluded');

  const { global, byCategory } = peerMultiples(snapshot.protocols);
  const changes = candidates.map((p) => p.change_7d).filter((x): x is number => x !== null);
  const medianChange = changes.length ? median(changes) : 0;

  const scored = candidates.map((p) => {
    const lane = lanes.get(p.slug) as Lane;
    const cat = p.category ?? 'Uncategorised';
    const peer = byCategory.get(cat) ?? { multiple: clamp(PRIOR_MULTIPLE[cat] ?? global * 0.85, 0.03, 0.95), peers: 0 };
    const propensity = PROPENSITY[cat] ?? DEFAULT_PROPENSITY;
    const excess = p.change_7d === null ? null : p.change_7d - medianChange;
    const momentum = excess === null ? 0.97 : clamp(1 + 0.55 * Math.tanh(excess / 15), 0.6, 1.55);
    const age = ageDays(p, snapshot.as_of);
    const maturity = maturityFactor(age);
    const reach = clamp(1 + 0.045 * Math.log2(Math.max(1, p.chains.length)), 1, 1.18);
    // A protocol named for its only chain usually sits on a chain asset that already trades;
    // value accrues there first, so the protocol's own launch claim is discounted.
    const chainOverlap = p.chains.length === 1 && p.name.toLowerCase().startsWith(p.chains[0]!.toLowerCase()) ? 0.45 : 1;
    const raw = p.tvl_usd * peer.multiple * FDV_UPLIFT * propensity * momentum * maturity * reach * chainOverlap;
    // Probability-weighted FDV above ~1.15x TVL needs extraordinary evidence; cap the claim there.
    const implied = Math.max(10_000, Math.round(Math.min(raw, p.tvl_usd * 1.15)));

    // Early score: who is worth farming before the crowd, independent of absolute size.
    const momentumPts = excess === null ? 12 : clamp(15 + 15 * Math.tanh(excess / 14), 0, 30);
    const youthPts = age === null ? 10 : age < 90 ? 17 : age < 365 ? 20 : age < 1095 ? 15 : age < 1460 ? 9 : 5;
    const headroomPts = clamp(25 * (1 - (Math.log10(Math.max(p.tvl_usd, 5e6)) - 6.7) / (9.45 - 6.7)), 2, 25);
    const heatPts = 15 * propensity;
    const reachPts = clamp(3 + 2.2 * Math.log2(Math.max(1, p.chains.length)), 3, 10);
    const early = Math.round(clamp(momentumPts + youthPts + headroomPts + heatPts + reachPts, 1, 99));

    const confidence = age !== null && p.change_7d !== null && Math.abs(p.change_7d) < 40 && age > 180
      ? 'A' : age !== null || p.change_7d !== null ? 'B' : 'C';

    return { p, lane, cat, peer, propensity, excess, momentum, age, maturity, reach, chainOverlap, implied, early, confidence };
  });

  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const rows: Row[] = scored.map((s, i) => {
    const plan = farmPlan(s.p, s.lane, capitalBand(s.p.tvl_usd));
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: s.implied,
      farm_steps: plan.steps,
      category: s.cat,
      lane: s.lane,
      watchlist: watchlist.has(s.p.slug),
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      chains: s.p.chains,
      age_days: s.age,
      early_score: s.early,
      tier: s.implied >= 100_000_000 ? 'S' : s.implied >= 40_000_000 ? 'A' : s.implied >= 15_000_000 ? 'B' : 'C',
      confidence: s.confidence,
      pool_at_8pct_usd: Math.round(s.implied * 0.08),
      capital_band: capitalBand(s.p.tvl_usd),
      weekly_minutes: plan.weeklyMinutes,
      horizon_weeks: plan.horizon,
      thesis: thesisFor(s.p, s.lane, s.excess, s.age),
      risks: risksFor(s.p, s.lane),
      breakdown: {
        peer_multiple: Number(s.peer.multiple.toFixed(3)),
        peer_count: s.peer.peers,
        fdv_uplift: FDV_UPLIFT,
        propensity: s.propensity,
        momentum: Number(s.momentum.toFixed(3)),
        maturity: s.maturity,
        reach: Number(s.reach.toFixed(3)),
        chain_overlap: s.chainOverlap,
      },
    };
  });

  const multiplesTable = [...byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: Number(v.multiple.toFixed(3)), peers: v.peers }))
    .sort((a, b) => b.peers - a.peers)
    .slice(0, 14);

  const radar: Radar = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      scanned: snapshot.protocols.length,
      board_rows: rows.length,
      core_rows: rows.filter((r) => r.lane === 'core').length,
      adjacent_rows: rows.filter((r) => r.lane === 'adjacent').length,
      watchlist_total: snapshot.watchlist.length,
      watchlist_covered: rows.filter((r) => r.watchlist).length,
      live_set_aside: live.length,
      excluded: excluded.length,
      median_change_7d: Number(medianChange.toFixed(2)),
      combined_implied_usd: rows.reduce((n, r) => n + r.implied_value_usd, 0),
    },
    rows,
    methodology: {
      formula: 'implied = TVL x peer mcap/TVL multiple x 1.5 FDV uplift x launch propensity x momentum x maturity x chain reach',
      global_peer_multiple: Number(global.toFixed(3)),
      multiples: multiplesTable,
      propensity: PROPENSITY,
    },
    live: {
      count: live.length,
      examples: [...live].sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 8)
        .map((p) => ({ name: p.name, symbol: p.symbol, tvl_usd: p.tvl_usd })),
    },
  };
  return { board: rows, radar };
}

export function boardIssue(board: Row[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const [i, r] of board.entries()) {
    if (r.rank !== i + 1) return `rank sequence breaks at ${r.slug}`;
    if (!slugs.has(r.slug) || seen.has(r.slug)) return `bad or duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!(r.implied_value_usd > 0) || r.implied_value_usd > 100_000_000_000_000) return `implied value out of range at ${r.slug}`;
    if (r.implied_value_usd > prev) return `implied value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps count at ${r.slug}`;
    for (const step of r.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `farm step length ${n} at ${r.slug}`;
    }
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist protocol missing: ${slug}`;
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
