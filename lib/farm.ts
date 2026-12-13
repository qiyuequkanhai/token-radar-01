// Farm playbooks: concrete, category-shaped plans with capital, time and exit discipline.
// Every step is generated from the protocol's own record (name, category, chains, TVL, growth), so a
// protocol the snapshot gains tomorrow gets a plan without anyone editing a list. Phrasing rotates by
// a hash of the slug so 200 plans do not read as one pasted paragraph.

import type { Lane, Protocol } from './model.ts';

export interface FarmPlan {
  steps: string[];
  weeklyMinutes: number;
  horizon: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const pick = <T,>(xs: T[], seed: number, salt: number): T => xs[(seed + salt) % xs.length]!;

function money(tvl: number): string {
  return tvl >= 1e9 ? `$${(tvl / 1e9).toFixed(2)}B` : `$${Math.round(tvl / 1e6)}M`;
}

type Group =
  | 'dex' | 'lending' | 'perps' | 'vault' | 'basis' | 'stable' | 'rwa' | 'restake'
  | 'prediction' | 'chain' | 'payments' | 'generic';

function groupOf(category: string | null): Group {
  switch (category) {
    case 'Dexs': case 'Liquidity Manager': case 'Launchpad': return 'dex';
    case 'Lending': case 'Uncollateralized Lending': case 'CDP Manager': return 'lending';
    case 'Derivatives': case 'Interest Rate Derivatives': case 'OTC Marketplace': return 'perps';
    case 'Yield': case 'Yield Aggregator': case 'Onchain Capital Allocator': case 'Risk Curators':
    case 'Leveraged Farming': case 'Farm': case 'Indexes': case 'Governance Incentives':
      return 'vault';
    case 'Basis Trading': return 'basis';
    case 'CDP': case 'Dual-Token Stablecoin': case 'Stablecoin Issuer': case 'Stablecoin Wrapper':
      return 'stable';
    case 'RWA': return 'rwa';
    case 'Restaking': case 'Collateral Markets': case 'Liquid Staking': case 'Liquid Restaking':
    case 'Staking Pool': case 'Anchor BTC': case 'Decentralized BTC': case 'Token Locker':
      return 'restake';
    case 'Prediction Market': return 'prediction';
    case 'Chain': return 'chain';
    case 'Payments': case 'Crypto Card Issuer': case 'CeDeFi': case 'Insurance': return 'payments';
    default: return 'generic';
  }
}

export function farmPlan(p: Protocol, lane: Lane, capital: string): FarmPlan {
  const seed = hash(p.slug);
  const chain = p.chains[0] ?? 'its home chain';
  const altChain = p.chains[1] ?? chain;
  const gas = chain === 'Ethereum' ? '$8-$25 in gas per touch' : '$0.20-$2 in gas per touch';
  const cat = p.category ?? 'protocol';
  const growth = p.change_7d === null
    ? 'the snapshot prints no 7-day change, so size in slowly'
    : `TVL moved ${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}% in 7 days, so ${p.change_7d > 8 ? 'enter in tranches, not one market order' : p.change_7d < -8 ? 'wait for the outflow to slow before sizing up' : 'ordinary sizing is fine'}`;

  const setup = pick([
    `Set up one clean wallet for ${p.name} on ${chain} (budget ${capital}, ${gas}); keep it separate from any wallet you use for claims or trading, and record the first-deposit date — tenure is a common snapshot filter.`,
    `Fund a fresh ${chain} wallet with ${capital} for ${p.name} and make a small test transaction first (${gas}); a wallet whose first action predates any points announcement is worth more than a larger late one.`,
    `Open a dedicated ${chain} wallet for ${p.name}, fund ${capital}, and bridge only what you will deploy this month — idle bridged balance earns nothing and still carries bridge risk.`,
  ], seed, 1);

  const core: Record<Group, string[]> = {
    dex: [
      `Provide liquidity on ${p.name}'s deepest ${chain} pools rather than chasing the highest APR pair: put 60% in a stable/stable or blue-chip pair and 40% in the pair the protocol promotes, rebalancing weekly so fees, not emissions, carry the position.`,
      `Add genuine swap flow on top of the LP: 6-10 swaps a week across ${chain}${altChain !== chain ? ` and ${altChain}` : ''}, varied sizes and pairs, because DEX snapshots usually weight unique active days and volume alongside LP balance.`,
      `If ${p.name} runs points or a leaderboard, check whether LP, swap volume or both count before sizing; if neither is public, assume both do and split ${capital} roughly 70/30 LP-to-volume.`,
    ],
    lending: [
      `Supply the asset ${p.name} is shortest on (usually the stablecoin or ETH variant with the highest borrow demand) and borrow a modest 30-45% against it, keeping health factor above 1.6 so a bad week cannot liquidate the farm.`,
      `Run the supply-borrow loop at most twice: each loop multiplies points on paper and liquidation risk in practice. Rebalance weekly, repay first if utilisation spikes, and never loop a volatile collateral into a stable debt above 50% LTV.`,
      `Spread activity over at least 8 distinct weeks: lending airdrops have repeatedly weighted duration and net supplied balance over one-week whales, so ${capital} parked for a quarter beats triple that for a fortnight.`,
    ],
    perps: [
      `Trade ${p.name} like a market maker, not a gambler: post limit orders on the two deepest markets, keep net delta near zero with a hedge elsewhere, and target steady weekly volume rather than one heroic position.`,
      `Budget the farm as a cost line: with ${capital} margin, accept $30-$120 a week in fees/funding bleed as the price of volume, stop if realised losses pass 8% of margin, and never chase a liquidation back.`,
      `Use every surface the venue offers — spot if it exists, vaults/HLP-style pools, referrals you actually onboard — because perps points programmes have consistently rewarded breadth across products, not volume alone.`,
    ],
    vault: [
      `Deposit into ${p.name}'s flagship vault on ${chain} first and a second, younger vault with the rest: flagship vaults anchor any snapshot, young vaults are where early-depositor multipliers usually hide.`,
      `Leave the deposit untouched for full epochs and compound rewards weekly instead of withdrawing: vault points are typically time-weighted balance, so churn resets the very thing being measured.`,
      `Read what the vault actually holds before sizing ${capital}: if yield comes from one underlying protocol, you are farming two launches at once — that is a feature, but size for the weaker of the two.`,
    ],
    basis: [
      `Run the basis trade as designed: long the spot/yield-bearing leg inside ${p.name}, short the matching perp, and keep the hedge ratio rebalanced weekly so funding, not direction, is the P&L.`,
      `Watch funding like a hawk: if funding flips negative for more than a few days, halve the position rather than paying to farm; a points programme rarely reimburses a month of negative carry.`,
      `Keep ${capital} split across two maturities or venues if ${p.name} offers them, so one expiry or one venue's risk limits cannot force an unwind at the worst moment.`,
    ],
    stable: [
      `Mint and hold ${p.name}'s stablecoin rather than only supplying collateral: issuers snapshot minters and holders, and the held balance is the cheapest signal to maintain at ${capital} scale.`,
      `Keep collateral ratio comfortably above the minimum (target 1.8x or better) and set a price alert 15% above liquidation; a farmed position that gets liquidated farms nothing.`,
      `Use the stablecoin where it earns: lend it, LP it against a major stable, or park it in the protocol's own savings module, rotating monthly so activity spans several snapshot windows.`,
    ],
    rwa: [
      `Check eligibility first: ${p.name} is RWA, so confirm KYC, jurisdiction and minimums before moving ${capital}; a deposit you cannot legally redeem is not a farm, it is a donation.`,
      `Hold through at least one full distribution cycle and reinvest distributions in-product: RWA token launches, when they come, tend to reward holders of record across time, not one-week tourists.`,
      `Keep position size honest about liquidity: RWA redemptions can queue for days, so farm with money you will not need this quarter and keep the rest in liquid stables.`,
    ],
    restake: [
      `Stake or restake through ${p.name} and delegate to an operator/validator with a clean record and less than 5% of total stake: operator choice has mattered in past distributions and decentralisation is usually rewarded.`,
      `Hold the receipt token and use it once in a lending or LP market on ${chain} rather than leaving it idle — composability usage is the second signal restaking snapshots tend to count.`,
      `Respect lockups: note the unbonding period in your tracker before depositing ${capital}, and stagger entries monthly so part of the position is always near liquid.`,
    ],
    prediction: [
      `Trade ${p.name} markets you actually have a view on, in small size across many markets: prediction venues snapshot breadth, accuracy and liquidity provision, not one lucky bet.`,
      `Provide liquidity on the deepest political/sport markets during quiet hours when spreads widen, and pull it before scheduled news; maker flow is the cheapest volume on a prediction book.`,
      `Keep a weekly cadence for a full quarter with ${capital} as bankroll and a hard stop at -20%: the farm is the activity record, and blowing the bankroll ends it.`,
    ],
    chain: [
      `Bridge ${capital} onto ${chain} through the canonical route and use the chain weekly: swaps, lending, one NFT or game interaction — chain launches snapshot genuine cross-app activity, not a bridged-and-idle balance.`,
      `Spread across at least four native apps and keep small balances in each; a single-app footprint reads as mercenary, a spread footprint reads as a user.`,
      `If validators or staking are open, stake a slice natively and vote in governance when it exists: early governance participation is a recurring airdrop filter.`,
    ],
    payments: [
      `Use ${p.name} for real flow: route a recurring payment or card spend through it weekly, because payments launches snapshot transaction count and retention, not parked balance.`,
      `Keep ${capital} as working float, top up monthly, and complete every profile/KYC step the product offers — verified, retained users are the cohort payments tokens reward.`,
      `Invite one or two real counterparties and transact with them; a small genuine network beats a ring of your own wallets, which filters catch easily.`,
    ],
    generic: [
      `Use ${p.name}'s core product weekly on ${chain} with ${capital}: whatever the main verb is — deposit, trade, mint, stake — do it at a steady cadence rather than in one burst.`,
      `Cover the surfaces: if ${p.name} has a second product, a testnet, governance or a points page, touch each monthly; breadth across surfaces is the most common snapshot dimension after balance.`,
      `Stay for a full quarter before judging: at ${money(p.tvl_usd)} TVL this is an early position, and early-and-still-here is exactly the cohort launches pay.`,
    ],
  };

  const quality = pick([
    `Quality over quantity: one wallet, organic timing, no round-number deposits, no same-block in-and-out. Sybil filters are the main way a correct farm still pays zero, and ${growth}.`,
    `Do not split into many wallets to look like many users; ${p.name} at ${money(p.tvl_usd)} TVL will have a short list to filter, and clusters are easy to spot. One honest wallet, sized ${capital}, held longer.`,
    `Keep a simple log — date, action, balance, gas — and review it monthly. If a points dashboard appears, your log tells you within a day whether your activity is even counting.`,
  ], seed, 2);

  const horizon = p.tvl_usd >= 100_000_000 ? '12-24 weeks' : p.tvl_usd >= 30_000_000 ? '8-16 weeks' : '6-12 weeks';
  const exit = pick([
    `Review at ${horizon}: if ${p.name} has announced a token, snapshot or points end-date, hold through it; if TVL has halved with no communication, cut to a stub position and redeploy the rest.`,
    `Set the exit before you enter: ${horizon} horizon, then reassess. Triggers to leave early — a security incident, TVL down 40% from entry, or rewards diluted below gas cost for three straight weeks.`,
    `Plan the claim now: keep gas money on ${chain}${altChain !== chain ? ` and ${altChain}` : ''}, watch the protocol's official channels monthly, and never click claim links from search ads or DMs when a launch does come.`,
  ], seed, 3);

  const steps = [setup, ...core[groupOf(p.category)], quality, exit];
  if (lane === 'adjacent') {
    steps.splice(1, 0, `Lane check: ${p.name} is adjacent, not core — the staked asset already trades, so you are farming a possible governance token for the ${cat.toLowerCase()} protocol itself. Size it as a satellite position, not a main farm.`);
  }
  const weeklyMinutes = groupOf(p.category) === 'perps' || groupOf(p.category) === 'prediction' ? 90
    : groupOf(p.category) === 'dex' || groupOf(p.category) === 'basis' ? 45 : 25;
  return { steps, weeklyMinutes, horizon };
}
