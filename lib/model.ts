// Launch Radar model.
//
// The snapshot is the only input. Nothing here knows a protocol's name:
// every row is scored by the same function from TVL, 7-day growth, age,
// chain breadth and category, and the headline multiple is calibrated
// from the snapshot itself -- the median market-cap / TVL of protocols
// whose token already trades, per category, shrunk toward the global
// median when a category has few traded peers. Protocols that already
// trade are never ranked; they are the measuring stick, shown apart.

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

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  tier: string;
  confidence: number;
  farmability: number;
  comp_multiple: number;
  comp_peers: number;
  gross_value_usd: number;
  factors: { growth: number; maturity: number; breadth: number; accrual: number; size: number };
  rationale: string;
  capital_usd: number;
  weekly_minutes: number;
}

const DAY = 86_400_000;
export const BOARD_ROWS = 240;

// Categories that are a wrapped / staked / bridged claim on a token that
// already trades, or an exchange balance sheet. Their TVL is real, but a
// "launch" there is not a new token, so they never fill the early board.
// (A watchlist slug is always kept, whatever its category.)
const NOT_A_LAUNCH = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX', 'Liquid Staking Tokens',
]);

// How much of a protocol's TVL a future token can plausibly claim.
// A DEX or perp venue can route fees to a token; a risk curator is a
// service business whose vault depositors, not a token, own the assets;
// RWA issuers face securities law and KYC, so a freely traded governance
// token captures far less. This is the model's main judgement call.
const ACCRUAL: Record<string, number> = {
  'Dexs': 1.0, 'Derivatives': 1.0, 'Lending': 0.95, 'CDP': 0.9,
  'Collateral Markets': 0.9, 'Chain': 0.9, 'Restaking': 0.85,
  'Yield': 0.85, 'Basis Trading': 0.8, 'Governance Incentives': 0.8,
  'Insurance': 0.75, 'Yield Aggregator': 0.75, 'Payments': 0.7,
  'Liquidity Manager': 0.7, 'Onchain Capital Allocator': 0.6,
  'CeDeFi': 0.6, 'Staking Pool': 0.6, 'RWA': 0.55,
  'Stablecoin Wrapper': 0.5, 'Risk Curators': 0.45,
};
const accrualOf = (category: string): number => ACCRUAL[category] ?? 0.72;

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_HEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export const recordsNoToken = (p: Protocol): boolean => p.gecko_id === null && p.symbol === null;

export function isEarlyCandidate(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && NOT_A_LAUNCH.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_HEAD.test(p.name)) return false;
  return p.tvl_usd >= 5_000_000;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const days = Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / DAY);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round = (x: number, places: number): number => {
  const f = 10 ** places;
  return Math.round(x * f) / f;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface CompTable {
  globalMultiple: number;
  tradedCount: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
}

// Calibrate from the traded set: for each category, the median
// mcap/TVL of its traded protocols, with ratios winsorised so one
// memecoin-priced outlier cannot set the price for a whole sector.
// Categories with few peers shrink toward the global median.
export function calibrate(protocols: Protocol[]): CompTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (recordsNoToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.01, 1.5);
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(key, list);
  }
  const globalMultiple = all.length > 0 ? median(all) : 0.25;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    const peers = ratios.length;
    // Eight pseudo-peers at the global median: a category priced by a
    // single traded protocol is mostly that protocol, not a sector.
    const shrunk = (peers * median(ratios) + 8 * globalMultiple) / (peers + 8);
    byCategory.set(category, { multiple: clamp(shrunk, 0.03, 1.1), peers });
  }
  return { globalMultiple, tradedCount: all.length, byCategory };
}

interface Scored {
  protocol: Protocol;
  implied: number;
  gross: number;
  multiple: number;
  peers: number;
  age: number | null;
  confidence: number;
  farmability: number;
  factors: Row['factors'];
}

// The five factors, each stated on the dashboard so a reader can audit
// any row: growth is damped with tanh so a one-week spike cannot double
// a valuation; maturity saturates, because surviving two years without
// a token is evidence, surviving six is not three times the evidence;
// breadth rewards distribution across chains; size compresses the
// multiple at the top, where TVL is increasingly mercenary.
export function score(p: Protocol, snapshot: Snapshot, comps: CompTable): Scored {
  const category = p.category ?? 'Uncategorised';
  const comp = comps.byCategory.get(category) ?? { multiple: comps.globalMultiple, peers: 0 };
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growth = p.change_7d === null ? 0.97 : 1 + 0.35 * Math.tanh(p.change_7d / 18);
  const maturity = age === null ? 0.88 : 0.72 + 0.38 * (1 - Math.exp(-age / 540));
  const breadth = 1 + 0.045 * Math.sqrt(Math.max(0, Math.min(p.chains.length, 12) - 1));
  const accrual = accrualOf(category);
  const size = clamp((p.tvl_usd / 100_000_000) ** -0.06, 0.78, 1.16);
  const gross = p.tvl_usd * comp.multiple;
  const implied = Math.max(10_000, Math.round(gross * growth * maturity * breadth * accrual * size));

  let confidence = 42;
  if (age !== null) confidence += 14;
  if (p.change_7d !== null) confidence += 10;
  confidence += Math.min(14, comp.peers * 2);
  confidence += p.tvl_usd >= snapshot.floor_usd ? 10 : p.tvl_usd >= 20_000_000 ? 6 : 3;
  if (p.chains.length >= 3) confidence += 5;
  confidence = clamp(Math.round(confidence), 30, 96);

  const cheapChains = ['Base', 'Arbitrum', 'Optimism', 'Solana', 'Polygon', 'BSC', 'Avalanche', 'Sui', 'Monad', 'Ink', 'Plasma'];
  let farmability = 38 + accrual * 30;
  if (p.chains.some((c) => cheapChains.includes(c))) farmability += 14;
  if (p.chains.length >= 3) farmability += 8;
  if (category === 'RWA' || category === 'CeDeFi') farmability -= 18; // KYC gates
  if (p.tvl_usd < 20_000_000) farmability += 6; // small pools: a modest deposit still registers
  farmability = clamp(Math.round(farmability), 5, 98);

  return {
    protocol: p, implied, gross: Math.round(gross), multiple: comp.multiple,
    peers: comp.peers, age, confidence, farmability,
    factors: {
      growth: round(growth, 3), maturity: round(maturity, 3), breadth: round(breadth, 3),
      accrual: round(accrual, 3), size: round(size, 3),
    },
  };
}

const money = (n: number): string =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}k`;

// Suggested core capital scales with how much company you have: in a
// $2B protocol $250 is invisible; in a $6M one it is a real position.
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 2500;
  if (tvl >= 300_000_000) return 1000;
  if (tvl >= 80_000_000) return 500;
  if (tvl >= 20_000_000) return 250;
  return 100;
}

function gasNote(chain: string): string {
  if (chain === 'Solana') return 'Solana fees are under $0.01 a transaction';
  if (['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Ink', 'Monad', 'Plasma', 'BSC', 'Avalanche'].includes(chain)) {
    return `a ${chain} transaction costs roughly $0.02-$0.50`;
  }
  if (chain === 'Bitcoin') return 'Bitcoin transactions cost $1-$10 when the mempool is busy';
  if (chain === 'Ethereum') return 'budget $5-$25 per Ethereum transaction and batch actions';
  return `keep a small native-gas buffer on ${chain}`;
}

interface Playbook { action: string; weekly: string; risk: string; minutes: number }

function playbook(category: string, name: string, capital: number, chain: string): Playbook {
  const half = Math.round(capital / 2);
  switch (category) {
    case 'Dexs':
      return {
        action: `Provide liquidity with $${half} in a major pair and $${half} in a long-tail pair on ${chain}, then route 3-5 real swaps a week through ${name} instead of an aggregator`,
        weekly: 'rebalance ranges, collect fees and make at least one swap from a second wallet you control',
        risk: 'impermanent loss on volatile pairs; keep the long-tail leg small enough to lose',
        minutes: 20,
      };
    case 'Lending':
      return {
        action: `Supply $${capital} of a blue-chip asset on ${chain}, borrow about 30% against it, and re-supply the borrowed asset so both sides of the book show activity`,
        weekly: 'check health factor, top up collateral if it drifts toward 1.3, and repay/re-borrow once',
        risk: 'liquidation if collateral falls fast; never run a health factor under 1.4 unattended',
        minutes: 15,
      };
    case 'Derivatives':
      return {
        action: `Fund a $${capital} margin account on ${chain}, place small limit orders weekly and keep one delta-neutral position (long spot, short perp) open as a base`,
        weekly: 'trade at least twice, vary size and pair, and withdraw profits rather than compounding leverage',
        risk: 'funding-rate bleed and liquidation; cap leverage at 3x and size for a 20% adverse move',
        minutes: 25,
      };
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return {
        action: `Deposit $${capital} into two different vaults curated by ${name} on ${chain} and hold through at least one full reallocation cycle instead of chasing the top APY`,
        weekly: 'record vault APY and allocation changes; add a small top-up ($25-$50) every second week',
        risk: 'curator risk is real: the vault can allocate into a bad market, so split across curators',
        minutes: 10,
      };
    case 'RWA':
      return {
        action: `Complete KYC first (allow 1-3 days), then buy $${capital} of the smallest-denomination product on ${chain} and reinvest the first yield payment rather than withdrawing it`,
        weekly: 'log yield payments and keep identity documents current; RWA points, if any, reward holding period',
        risk: 'eligibility and securities rules vary by country; confirm you may legally hold it before depositing',
        minutes: 10,
      };
    case 'Restaking':
    case 'Collateral Markets':
      return {
        action: `Restake $${capital} of ETH or LST collateral on ${chain}, delegate to an operator with a clean record, and opt in to every AVS / module the dashboard offers`,
        weekly: 'check operator performance and slashing notices; claim and re-stake any rewards',
        risk: 'slashing and long withdrawal queues (often 7+ days); only restake capital you can lock',
        minutes: 15,
      };
    case 'CDP':
    case 'Stablecoin Wrapper':
      return {
        action: `Mint or buy $${capital} of the stablecoin on ${chain}, put half in the savings / staking module and use the other half in a lending market so both balances are visible`,
        weekly: 'watch the peg and collateral ratio; add a small mint or redemption to show two-way activity',
        risk: 'depeg risk is the whole trade; exit if the peg trades under $0.98 for more than a day',
        minutes: 10,
      };
    case 'Basis Trading':
    case 'Yield':
    case 'Yield Aggregator':
      return {
        action: `Deposit $${capital} into the flagship vault on ${chain} and leave it for a full epoch; basis and yield points usually weight time-in-vault over deposit size`,
        weekly: 'record the epoch rate, compound rewards, and avoid withdrawing mid-epoch',
        risk: 'negative funding can turn the vault yield negative; check the 30-day rate before topping up',
        minutes: 10,
      };
    case 'Chain':
      return {
        action: `Bridge $${capital} to ${name}, use its native DEX and lending market weekly, and hold a small balance of every asset the ecosystem promotes`,
        weekly: 'make 3-5 transactions across different apps; chain airdrops reward breadth of usage, not one big deposit',
        risk: 'bridge risk on the way in and out; use the canonical bridge and test with $20 first',
        minutes: 20,
      };
    case 'Insurance':
      return {
        action: `Buy a small cover policy (about $${Math.max(25, Math.round(capital / 10))} of premium) on ${chain} and also supply $${half} to the underwriting pool, so you appear on both sides`,
        weekly: 'renew cover before expiry and vote on any claims assessments that open',
        risk: 'underwriting capital can be claimed against; treat the pool deposit as at-risk, not savings',
        minutes: 15,
      };
    default:
      return {
        action: `Put $${capital} to work in ${name}'s core product on ${chain} -- deposit, stake or trade, whichever the app leads with -- and use a second feature in the same week`,
        weekly: 'repeat the core action once, claim any rewards, and keep a dated log of balances',
        risk: 'smart-contract risk; start with a $20 test transaction and verify the contract address',
        minutes: 15,
      };
  }
}

// Six concrete steps per row: verify, test, deploy, repeat, track, exit.
// Every step names a cost or a time, because "use the protocol" is not a plan.
export function farmSteps(p: Protocol, capital: number): string[] {
  const category = p.category ?? 'Uncategorised';
  const chain = p.chains[0] ?? 'its home chain';
  const book = playbook(category, p.name, capital, chain);
  const gas = gasNote(chain);
  return [
    `Verify first (20 minutes, $0): reach ${p.name} only from its official site or docs, bookmark it, and check the contract addresses there -- most farm losses are phishing, not markets.`,
    `Test with $20 on ${chain} before committing: one full deposit-and-withdraw cycle proves the route works; ${gas}.`,
    `Deploy the core position: ${book.action}. Total at risk about $${capital}, sized so a total loss is annoying, not ruinous.`,
    `Repeat weekly for 8-12 weeks (${book.minutes} minutes a week): ${book.weekly}. Consistency across weeks is what points systems usually weight.`,
    `Track it in a spreadsheet (5 minutes a week): date, balance, rewards claimed and gas spent. If rewards plus yield do not cover gas after 6 weeks, halve the position.`,
    `Know the exit before any snapshot: main risk is ${book.risk}. Review monthly; if TVL falls 40% from entry or the team goes quiet for 60 days, withdraw and move the capital to the next row.`,
  ];
}

function tierFor(rank: number, total: number): string {
  const pct = rank / total;
  if (pct <= 0.05) return 'S';
  if (pct <= 0.18) return 'A';
  if (pct <= 0.45) return 'B';
  return 'C';
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  global_multiple: number;
  traded_count: number;
  protocol_count: number;
  watchlist_count: number;
  early_count: number;
  rows: Row[];
  live: { slug: string; name: string; category: string; symbol: string | null; tvl_usd: number; mcap_usd: number; ratio: number }[];
  categories: { name: string; rows: number; multiple: number; peers: number }[];
}

export function buildRadar(snapshot: Snapshot): Radar {
  const comps = calibrate(snapshot.protocols);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);

  const chosen = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => isEarlyCandidate(p) && !chosen.has(p.slug))
    .map((p) => score(p, snapshot, comps))
    .sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  for (const s of early) {
    if (chosen.size >= BOARD_ROWS) break;
    chosen.set(s.protocol.slug, s.protocol);
  }

  const scored = [...chosen.values()]
    .map((p) => score(p, snapshot, comps))
    .sort((a, b) => b.implied - a.implied || b.protocol.tvl_usd - a.protocol.tvl_usd || (a.protocol.slug < b.protocol.slug ? -1 : 1));

  // Ranks must be a clean 1..N with values never rising: enforce a
  // strictly falling ladder so near-ties still read as a ranking.
  let ceiling = Number.POSITIVE_INFINITY;
  const rows: Row[] = scored.map((s, i) => {
    const implied = Math.min(s.implied, ceiling);
    ceiling = implied - 1;
    const p = s.protocol;
    const capital = capitalFor(p.tvl_usd);
    const category = p.category ?? 'Uncategorised';
    return {
      slug: p.slug,
      name: p.name,
      rank: i + 1,
      implied_value_usd: implied,
      farm_steps: farmSteps(p, capital),
      category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: s.age,
      watchlist: watch.has(p.slug),
      tier: tierFor(i + 1, scored.length),
      confidence: s.confidence,
      farmability: s.farmability,
      comp_multiple: round(s.multiple, 3),
      comp_peers: s.peers,
      gross_value_usd: s.gross,
      factors: s.factors,
      rationale:
        `${money(p.tvl_usd)} TVL x ${round(s.multiple, 2)}x ${category} comp multiple ` +
        `(${s.peers} traded peer${s.peers === 1 ? '' : 's'}, global median ${round(comps.globalMultiple, 2)}x) ` +
        `x growth ${s.factors.growth} x maturity ${s.factors.maturity} ` +
        `x breadth ${s.factors.breadth} x accrual ${s.factors.accrual} x size ${s.factors.size}.`,
      capital_usd: capital,
      weekly_minutes: playbook(category, p.name, capital, p.chains[0] ?? '').minutes,
    };
  });

  const live = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 18)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category ?? 'Uncategorised', symbol: p.symbol,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd ?? 0,
      ratio: round((p.mcap_usd ?? 0) / Math.max(1, p.tvl_usd), 3),
    }));

  const catCounts = new Map<string, number>();
  for (const r of rows) catCounts.set(r.category, (catCounts.get(r.category) ?? 0) + 1);
  const categories = [...catCounts.entries()]
    .map(([name, count]) => {
      const comp = comps.byCategory.get(name);
      return { name, rows: count, multiple: round(comp?.multiple ?? comps.globalMultiple, 3), peers: comp?.peers ?? 0 };
    })
    .sort((a, b) => b.rows - a.rows || (a.name < b.name ? -1 : 1));

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    global_multiple: round(comps.globalMultiple, 4),
    traded_count: comps.tradedCount,
    protocol_count: snapshot.protocols.length,
    watchlist_count: snapshot.watchlist.length,
    early_count: rows.filter((r) => !r.watchlist).length,
    rows,
    live,
    categories,
  };
}

// Self-check mirroring the gate, so a bad board fails here, loudly,
// instead of in the sandbox.
export function boardIssue(radar: Radar, snapshot: Snapshot): string | null {
  const rows = radar.rows;
  if (rows.length < 100 || rows.length > 4000) return `board holds ${rows.length} rows`;
  const slugs = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [i, row] of rows.entries()) {
    if (row.rank !== i + 1) return `rank ${row.rank} at position ${i + 1}`;
    if (slugs.has(row.slug)) return `duplicate slug ${row.slug}`;
    slugs.add(row.slug);
    if (!(row.implied_value_usd > 0) || row.implied_value_usd > previous) return `value rises at ${row.slug}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm steps at ${row.slug}`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `farm step length ${len} at ${row.slug}`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!slugs.has(slug)) return `watchlist slug ${slug} missing`;
  }
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot is missing protocols/watchlist arrays');
  }
  return raw;
}
