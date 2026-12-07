// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token for the early set only when its index entry records no token at all (no market cap, no
// CoinGecko id, no symbol). The snapshot's live-token protocols are kept apart and shown as the
// market's own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures:
//
//   comparable ratio = mcap_usd / tvl_usd for tokenized protocols with a positive market cap
//   multiple         = the category median ratio when the category has at least 3 comparables,
//                      otherwise the global median ratio, otherwise a conservative 0.25 fallback
//   range            = the same calculation at the comparable set's first/third quartile ratios
//   growthMult       = 1 + clamp(change_7d, -40, 80) / 100 x 0.25
//   maturityMult     = 0.75 + min(age_days, 1095) / 1095 x 0.25  (age unknown: 365 days)
//   implied          = max(1, round(tvl_usd x multiple x growthMult x maturityMult))
//
// Zero or negative market caps in the snapshot cannot support a valuation ratio, so comparable sets
// use positive market caps only. No protocol name is ever special-cased: the same function scores
// every row, and every ordering below has an explicit code-point tie-breaker.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  min_comparables: number;
  fallback_multiple: number;
  fallback_range_low_factor: number;
  fallback_range_high_factor: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  min_comparables: 3,
  fallback_multiple: 0.25,
  fallback_range_low_factor: 0.5,
  fallback_range_high_factor: 2,
  growth_weight: 0.25,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.75,
  maturity_range: 0.25,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar may carry, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The comparable evidence behind one row's multiple. */
export interface ComparableStats {
  source: 'category' | 'global' | 'fallback';
  category: string | null;
  count: number;
  category_count: number;
  median_ratio: number;
  q1_ratio: number;
  q3_ratio: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  implied_value_low_usd: number;
  implied_value_high_usd: number;
  valuation_rationale: string;
  model: {
    comparable_source: 'category' | 'global' | 'fallback';
    comparable_category: string | null;
    comparable_count: number;
    category_comparable_count: number;
    comparable_median_ratio: number;
    comparable_q1_ratio: number;
    comparable_q3_ratio: number;
    applied_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    rationale: string;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row's figures plus its farm plan, verbatim. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_value_low_usd: number;
  implied_value_high_usd: number;
  applied_multiple: number;
  comparable_source: 'category' | 'global' | 'fallback';
  comparable_count: number;
  valuation_rationale: string;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** Code-point string order: explicit and identical in every runtime, unlike locale collation. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** A ratio with four decimals, formatted without any locale-dependent separators. */
function fmtRatio(n: number): string {
  return n.toFixed(4);
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty numeric list, on a sorted copy. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A nearest-rank quartile of a non-empty numeric list, on a sorted copy. */
function quartile(values: number[], q: 0.25 | 0.75): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[at]!;
}

/** The comparable ratios in one set of protocols: positive market cap over TVL. */
function ratiosOf(protocols: SnapshotProtocol[]): number[] {
  return protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => p.mcap_usd! / p.tvl_usd)
    .sort((a, b) => a - b);
}

interface ComparableIndex {
  global: number[];
  byCategory: Map<string, number[]>;
  countFor: Map<string, number>;
}

/** Every comparable set the valuation may draw on, built once from the whole snapshot. */
function comparableIndex(protocols: SnapshotProtocol[]): ComparableIndex {
  const global = ratiosOf(protocols);
  const grouped = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    const key = p.category ?? '';
    const list = grouped.get(key);
    if (list === undefined) grouped.set(key, [p]);
    else list.push(p);
  }
  const byCategory = new Map<string, number[]>();
  const countFor = new Map<string, number>();
  for (const [key, list] of grouped) {
    const ratios = ratiosOf(list);
    byCategory.set(key, ratios);
    countFor.set(key, ratios.length);
  }
  return { global, byCategory, countFor };
}

/** The comparable set one protocol is valued against: its category's, the global set, or the fallback. */
function comparableStatsFor(p: SnapshotProtocol, index: ComparableIndex, model: ModelConstants): ComparableStats {
  const key = p.category ?? '';
  const categoryRatios = index.byCategory.get(key) ?? [];
  const categoryCount = index.countFor.get(key) ?? 0;
  if (categoryRatios.length >= model.min_comparables) {
    return {
      source: 'category',
      category: p.category,
      count: categoryRatios.length,
      category_count: categoryCount,
      median_ratio: median(categoryRatios),
      q1_ratio: quartile(categoryRatios, 0.25),
      q3_ratio: quartile(categoryRatios, 0.75),
    };
  }
  if (index.global.length > 0) {
    return {
      source: 'global',
      category: p.category,
      count: index.global.length,
      category_count: categoryCount,
      median_ratio: median(index.global),
      q1_ratio: quartile(index.global, 0.25),
      q3_ratio: quartile(index.global, 0.75),
    };
  }
  return {
    source: 'fallback',
    category: p.category,
    count: 0,
    category_count: categoryCount,
    median_ratio: model.fallback_multiple,
    q1_ratio: model.fallback_multiple * model.fallback_range_low_factor,
    q3_ratio: model.fallback_multiple * model.fallback_range_high_factor,
  };
}

/** The short per-row explanation of where the multiple came from and what adjusted it. */
function rationaleFor(stats: ComparableStats, growthMult: number, maturityMult: number, model: ModelConstants): string {
  const adjustments = `Growth x${growthMult.toFixed(2)} and maturity x${maturityMult.toFixed(2)} applied.`;
  if (stats.source === 'category') {
    return `Category median mcap/TVL ${fmtRatio(stats.median_ratio)} from ${stats.count} positive-mcap comparables in ${stats.category ?? 'the uncategorised set'} (IQR ${fmtRatio(stats.q1_ratio)}-${fmtRatio(stats.q3_ratio)}). ${adjustments}`;
  }
  if (stats.source === 'global') {
    return `Global median mcap/TVL ${fmtRatio(stats.median_ratio)} from ${stats.count} positive-mcap comparables; category ${stats.category ?? 'uncategorised'} has only ${stats.category_count} (below the ${model.min_comparables}-comparable minimum). ${adjustments}`;
  }
  return `No positive-mcap comparables in the snapshot; conservative fallback multiple ${fmtRatio(stats.median_ratio)}. ${adjustments}`;
}

/** The full valuation one protocol gets: centre, range, adjustments and their evidence. */
export function valuation(
  protocol: SnapshotProtocol,
  asOf: string,
  stats: ComparableStats,
  model: ModelConstants,
): { implied: number; low: number; high: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; rationale: string } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const adjust = growthMult * maturityMult;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * stats.median_ratio * adjust));
  const low = Math.max(1, Math.round(protocol.tvl_usd * stats.q1_ratio * adjust));
  const high = Math.max(low, Math.round(protocol.tvl_usd * stats.q3_ratio * adjust));
  return { implied, low, high, growthPct, growthMult, maturityMult, age, rationale: rationaleFor(stats, growthMult, maturityMult, model) };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories whose products are derivatives of an already-tokenized protocol, never early rows. */
export const EARLY_EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking']);

/** Name markers of wrapped or staked derivative products, never early rows. */
const DERIVATIVE_NAME = /(staked|staking|wrapped)/i;

/** Whether a protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol may be an early row: pre-token, not an exchange, not a versioned pool, and not a
 * wrapped/staked/bridge derivative of an already-tokenized protocol.
 */
export function isEarlyRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category === 'CEX') return false;
  if (p.category !== null && EARLY_EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (DERIVATIVE_NAME.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const comparables = comparableIndex(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, ranked first-class by the same function as every other
  // row. The early-row exclusions never remove a watchlist protocol.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isEarlyRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || compareText(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const stats = comparableStatsFor(p, comparables, model);
    const v = valuation(p, snapshot.as_of, stats, model);
    return { p, stats, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || compareText(a.p.slug, b.p.slug));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    implied_value_low_usd: s.v.low,
    implied_value_high_usd: s.v.high,
    valuation_rationale: s.v.rationale,
    model: {
      comparable_source: s.stats.source,
      comparable_category: s.stats.category,
      comparable_count: s.stats.count,
      category_comparable_count: s.stats.category_count,
      comparable_median_ratio: round6(s.stats.median_ratio),
      comparable_q1_ratio: round6(s.stats.q1_ratio),
      comparable_q3_ratio: round6(s.stats.q3_ratio),
      applied_multiple: s.stats.median_ratio,
      growth_pct: s.v.growthPct,
      growth_multiplier: s.v.growthMult,
      maturity_multiplier: s.v.maturityMult,
      age_days: s.v.age,
      rationale: s.v.rationale,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

type FarmKind = 'lending' | 'dex' | 'vault' | 'bridge' | 'staking' | 'derivatives' | 'prediction' | 'stable' | 'rwa' | 'insurance' | 'chain' | 'governance' | 'nft' | 'payments' | 'launchpad' | 'generic';

/** The farm shape a category takes, from the category string alone. */
function farmKind(p: SnapshotProtocol): FarmKind {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('collateral')) return 'lending';
  if (c.includes('cdp') || c.includes('stable')) return 'stable';
  if (c.includes('dex') || c.includes('liquidity')) return 'dex';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return 'derivatives';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('farm')) return 'vault';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  if (c === 'chain') return 'chain';
  if (c.includes('governance')) return 'governance';
  if (c.includes('nft')) return 'nft';
  if (c.includes('payment')) return 'payments';
  if (c.includes('launchpad')) return 'launchpad';
  return 'generic';
}

/** The category's opening position, in the words a farmer can follow. */
function primaryAction(kind: FarmKind, p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  switch (kind) {
    case 'lending': return `Supply $${capital} of USDC as collateral to ${name} on ${chain} and keep the supplied position open.`;
    case 'stable': return `Deposit $${capital} of USDC into ${name} on ${chain}; if the app offers a collateral position, open it at that size and keep it open.`;
    case 'dex': return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain}, split across the pool's two sides, and keep the position open.`;
    case 'vault': return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
    case 'bridge': return `Bridge $${capital} of USDC to ${chain} through ${name} and make one transaction with the bridged funds on arrival.`;
    case 'staking': return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the staking receipt in the same wallet.`;
    case 'derivatives': return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge no larger than the deposit.`;
    case 'prediction': return `Fund ${name} with $${capital} and place one position in an open market.`;
    case 'rwa': return `Deposit or mint $${capital} of the yield asset ${name} offers on ${chain} and hold it in the same wallet.`;
    case 'insurance': return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
    case 'chain': return `Move $${capital} to ${chain} and make a first transfer plus one transaction in a native app.`;
    case 'governance': return `Take a $${capital} position in ${name} on ${chain} and hold it so the wallet is visible to the protocol.`;
    case 'nft': return `List one item for sale on ${name} and bid $${capital} or less on one listed item.`;
    case 'payments': return `Send one payment of $${capital} or less through ${name} and let it settle.`;
    case 'launchpad': return `Register the wallet with ${name} and complete one participation step the app presents, capped at $${capital}.`;
    default: return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The category's second, distinct action: the step that separates a farmer from a one-off depositor. */
function secondaryAction(kind: FarmKind, p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  const small = Math.max(10, Math.round(capital / 5));
  switch (kind) {
    case 'lending': return `Borrow no more than $${small} against the collateral, hold it for at least 7 days, then repay in full; repeat the supply side once more before the hold ends.`;
    case 'stable': return `Repay or redeem a $${small} slice of the position, confirm the funds return, then rebuild the position to its original size.`;
    case 'dex': return `Make three small swaps through ${name} on separate days and claim any fees the position shows before the hold ends.`;
    case 'vault': return `After 7 days, add a $${small} top-up deposit so the wallet shows repeat deposits, not one visit.`;
    case 'bridge': return `Bridge $${small} back, or onward to a second chain ${name} lists, and make one transaction with the received funds.`;
    case 'staking': return `Claim or restake any rewards once, and test the unstaking flow with a $${small} slice before adding more.`;
    case 'derivatives': return `Adjust or close the hedge once and keep the margin on ${name} for at least 7 days afterwards.`;
    case 'prediction': return `Take a second, smaller position in a different market, or hold the first to settlement.`;
    case 'rwa': return `Request redemption of a $${small} slice, confirm it completes, then decide whether to re-enter at the original size.`;
    case 'insurance': return `Extend or renew the cover once before it lapses so the wallet shows continuing cover.`;
    case 'chain': return `Repeat the transfer-and-transact pattern on a second day so the wallet has activity in more than one session.`;
    case 'governance': return `Delegate or cast a vote in one governance decision ${name} presents, and keep the position through the vote.`;
    case 'nft': return `Complete one sale or purchase at the listed price so the wallet shows a settled trade, not only a listing.`;
    case 'payments': return `Send a second payment on a later day so the wallet shows repeat use, not one visit.`;
    case 'launchpad': return `Complete any follow-up step the app presents for the same participation and keep the resulting position.`;
    default: return `Make one more deposit of $${small} after 7 days so the wallet shows repeat use, not one visit.`;
  }
}

/** The risk that belongs to the category, stated on the plan itself. */
function riskNote(kind: FarmKind): string {
  switch (kind) {
    case 'lending': return 'Risk: liquidation if collateral falls, plus oracle and smart-contract risk; keep borrowed amounts small enough to repay at once.';
    case 'stable': return 'Risk: stable-asset depeg, redemption delay and smart-contract risk; test a small redemption before scaling up.';
    case 'dex': return 'Risk: impermanent loss and pool contract risk; a falling pair can leave the position worth less than holding.';
    case 'vault': return 'Risk: the vault strategy and its underlying positions can lose value; shares are not a guaranteed claim on the deposit.';
    case 'bridge': return 'Risk: bridge contract and message risk, plus arrival delays; never bridge funds you cannot wait for.';
    case 'staking': return 'Risk: slashing, lock-up and receipt-token depeg; unstaking can take longer than the plan allows for.';
    case 'derivatives': return 'Risk: liquidation and funding payments; a hedge that is too large becomes a directional bet.';
    case 'prediction': return 'Risk: a position can settle at zero; treat the stake as spent once placed.';
    case 'rwa': return 'Risk: issuer, redemption and eligibility risk sits off-chain as well as in the contract; confirm redemption works before scaling.';
    case 'insurance': return 'Risk: cover can exclude the loss that happens; read the policy terms shown in the app before relying on it.';
    case 'chain': return 'Risk: network and bridge risk on the way in; keep only the farming amount on the chain.';
    case 'governance': return 'Risk: the position asset can fall while held for a vote; governance activity is not a promise of any reward.';
    case 'nft': return 'Risk: the item may never resell; bid only what a total loss would not hurt.';
    case 'payments': return 'Risk: a payment to the wrong address cannot be reversed; verify the recipient before sending.';
    case 'launchpad': return 'Risk: participation can lock funds and any allocation can fall; cap the amount before starting.';
    default: return 'Risk: smart-contract and market risk on the whole position; a test withdrawal comes before any increase.';
  }
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names,
 * and it carries its category's risk note on the final step.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const kind = farmKind(p);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: primaryAction(kind, p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondaryAction(kind, p, capital, chain),
      cost: 'about $2 of gas, plus any fee the app shows before you confirm',
      time: '20 minutes, spread over the first week',
    },
    {
      text: `Repeat one action from steps 2-3 at one-quarter size each week, such as a deposit, a borrow, a swap, a stake or a vote, so the wallet keeps qualifying.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before adding more, withdraw or close a 10% test slice and log the wallet, the dates and every transaction. ${riskNote(kind)}`,
      cost: 'about $2 of gas for the test withdrawal, and never pay anyone to claim a reward',
      time: '10 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || compareText(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's form for data.js: the same figures and the same farm plan board.json carries. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_value_low_usd: row.implied_value_low_usd,
    implied_value_high_usd: row.implied_value_high_usd,
    applied_multiple: row.model.applied_multiple,
    comparable_source: row.model.comparable_source,
    comparable_count: row.model.comparable_count,
    valuation_rationale: row.valuation_rationale,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, ranges, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!Number.isSafeInteger(r.implied_value_low_usd) || !Number.isSafeInteger(r.implied_value_high_usd)) return `${r.slug} has a non-integer implied range`;
    if (r.implied_value_low_usd > r.implied_value_usd || r.implied_value_high_usd < r.implied_value_usd) return `${r.slug} has implied value outside its range`;
    if (typeof r.valuation_rationale !== 'string' || r.valuation_rationale.length < 20) return `${r.slug} has no valuation rationale`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
