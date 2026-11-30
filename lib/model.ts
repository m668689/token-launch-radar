// The radar's valuation model, version 2: one sealed snapshot in, one ranked board out.
//
// Every figure on the board is derived from the snapshot's own fields and nothing else:
// no clock, no randomness, no network, so two runs over the same snapshot are byte-identical.
//
//   implied = tvl_usd x category_multiple x growth_multiplier x maturity_multiplier
//             x breadth_multiplier x standing_multiplier x credibility_multiplier
//
//   category_multiple   MEASURED from this snapshot, not chosen: the median market-cap/TVL
//                       ratio of the protocols in the same category whose token already
//                       trades with a recorded market cap, shrunk toward the global median
//                       by sample size (k = 6) and clamped to [0.02, 1.5]. A category with
//                       no trading sample uses the global median. In this snapshot 128
//                       trading protocols carry a positive market cap; the global median
//                       of their ratios is ~0.21. Multiples are rounded to 4 decimals at
//                       measurement, so the printed multiple reproduces the printed base.
//   growth_multiplier   a log-return on the 7-day TVL change, clipped to the ratio band
//                       [0.5, 2], so one wild week cannot dominate: 1 + 0.45 x ln(ratio) /
//                       ln(2). The snapshot carries this one change and no daily series,
//                       so the model clips extremes; it does not claim to detect one-day
//                       pulses, and says so wherever the figure is shown. An unreported
//                       change scores a neutral 1 and is flagged, not faked.
//   maturity_multiplier a segmented utility on the record's length: a cold start is worth
//                       less, the golden window (one to four years) full weight, and a very
//                       long silence decays again — the zombie discount. Unknown age: 0.80.
//                       A log curve capped at one year was considered and rejected: most
//                       of this field is older than a year (the oldest record runs 1,486
//                       days), so a one-year cap would saturate exactly where the data
//                       lives, and no monotone curve can express the zombie discount.
//   breadth_multiplier  1 + 0.02 x min(chains - 1, 10). The snapshot names a protocol's
//                       chains but carries no per-chain TVL, so breadth is a count, and
//                       this model does not pretend to a concentration index (HHI, an
//                       effective chain count) it cannot compute from the fields given.
//   standing_multiplier 0.94 + 0.12 x the protocol's blended TVL percentile: its rank
//                       inside its own category mixed with its rank across the whole
//                       pre-token field by lambda = min(1, category size / 20), so a
//                       two-member category barely moves a row and a large one speaks
//                       for itself. A rank, so the size tail is handled by a statistic
//                       a whale cannot bend.
//   credibility_multiplier 0.95 + 0.05 x Sq / 100, where Sq is the row's data-credibility
//                       score below: a row the snapshot describes thinly is worth a
//                       little less than the same row described well, never nothing.
//
// Beside the dollar figure, every row carries a five-dimension radar score (0-100 each,
// weights in SCORE_WEIGHTS): size (the blended percentile itself), growth quality (the
// field percentile of the clipped log-return), maturity (the segmented utility x 100),
// breadth (capped extra chains x 10) and credibility Sq = 100 x (0.35 completeness +
// 0.25 time consistency + 0.25 anomaly plausibility + 0.15 verification). A dimension
// whose input is missing is shrunk toward neutral 50 by its data quality q — missing
// data is reported as unknown, never scored as zero. The board ranks by implied value;
// the score is the reader's diagnostic, and the dashboard can sort by it.
//
// Token evidence is tiered, and the words are kept honest: 'confirmed' means the house
// watchlist's own rule and all three token fields agree the snapshot records no token;
// 'likely' a long, categorised record with no token recorded; 'unverified' a thin or
// young record. None of them is proof a token does not exist — DefiLlama's record is
// the only witness here. The implied value is a heuristic, not a market valuation.
//
// Each row also carries signal tags and a risk level read off the same fields, and its
// farm plan is sized and worded from those tags. No protocol is ever named or
// special-cased in code: the same functions score every row.

/** One protocol in the sealed snapshot: exactly the ten fields the input carries. */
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

/** The model's fixed constants, restated on the dashboard so a reader can check the maths. */
export const MODEL = {
  multiple_shrink_k: 6,
  multiple_min: 0.02,
  multiple_max: 1.5,
  growth_weight: 0.45,
  growth_ratio_floor: 0.5,
  growth_ratio_cap: 2,
  unknown_age_multiplier: 0.8,
  breadth_per_extra_chain: 0.02,
  breadth_max_extra_chains: 10,
  standing_base: 0.94,
  standing_range: 0.12,
  standing_blend_full_size: 20,
  credibility_floor: 0.95,
  credibility_range: 0.05,
} as const;

/** The five-dimension radar score's weights: configurable, published, and summing to 1. */
export const SCORE_WEIGHTS = {
  size: 0.3,
  growth: 0.3,
  maturity: 0.15,
  breadth: 0.1,
  credibility: 0.15,
} as const;

/** This entry's model label, printed on the dashboard. */
export const MODEL_VERSION = 'radar-xc-2';

/** How many pre-token protocols below the watchlist floor join the board, largest TVL first. */
export const EARLY_ROWS = 160;

/** How many already-trading protocols the dashboard's live strip carries. */
export const LIVE_ROWS = 24;

/** One measured category multiple: the value used, and the sample it was measured from. */
export interface CategoryMultiple {
  multiple: number;
  samples: number;
}

/** The calibration the multiples were measured with, printed on the dashboard. */
export interface Calibration {
  global_multiple: number;
  sample_size: number;
  categories_measured: number;
}

/** The measured multiples for one snapshot: by category, plus the global fallback. */
export interface MultipleTable {
  byCategory: Map<string, CategoryMultiple>;
  global: CategoryMultiple;
  calibration: Calibration;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Measure what one dollar of TVL is worth, per category, from the protocols in this
 * snapshot whose token already trades: the median of market cap over TVL, shrunk
 * toward the global median by the sample's size so a category with one wild sample
 * (a 400x outlier sits in this snapshot) cannot set its own price.
 */
export function measureMultiples(snapshot: Snapshot): MultipleTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  all.sort((a, b) => a - b);
  const globalMedian = all.length > 0 ? median(all) : 0.17;
  const clampMultiple = (n: number) => round4(Math.min(MODEL.multiple_max, Math.max(MODEL.multiple_min, n)));
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of ratiosByCategory) {
    ratios.sort((a, b) => a - b);
    const shrunk = (ratios.length * median(ratios) + MODEL.multiple_shrink_k * globalMedian) / (ratios.length + MODEL.multiple_shrink_k);
    byCategory.set(category, { multiple: clampMultiple(shrunk), samples: ratios.length });
  }
  return {
    byCategory,
    global: { multiple: clampMultiple(globalMedian), samples: all.length },
    calibration: {
      global_multiple: clampMultiple(globalMedian),
      sample_size: all.length,
      categories_measured: byCategory.size,
    },
  };
}

/** The multiple one protocol is scored with: its category's measured value, else the global. */
function multipleFor(p: SnapshotProtocol, table: MultipleTable): CategoryMultiple {
  if (p.category !== null) {
    const measured = table.byCategory.get(p.category);
    if (measured !== undefined) return measured;
  }
  return table.global;
}

/** Where a standing percentile came from: its category, the whole field, or the blend. */
export type StandingScope = 'category' | 'blended' | 'global';

/**
 * Each pre-token protocol's blended TVL percentile: its rank inside its own category
 * mixed with its rank across the whole rankable universe by lambda = min(1, group / 20).
 * A category of 20 or more speaks for itself; a two-member category barely moves a row.
 */
export function categoryPercentiles(universe: SnapshotProtocol[]): Map<string, { pct: number; scope: StandingScope }> {
  const byRank = (list: SnapshotProtocol[], key: (p: SnapshotProtocol) => number) => {
    const sorted = [...list].sort((a, b) => key(a) - key(b) || (a.slug < b.slug ? -1 : 1));
    const out = new Map<string, number>();
    sorted.forEach((p, i) => out.set(p.slug, sorted.length <= 1 ? 0.5 : i / (sorted.length - 1)));
    return out;
  };
  const global = byRank(universe, (p) => p.tvl_usd);
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of universe) {
    if (p.category === null) continue;
    const list = groups.get(p.category) ?? [];
    list.push(p);
    groups.set(p.category, list);
  }
  const groupRanks = new Map<string, Map<string, number>>();
  for (const [category, list] of groups) groupRanks.set(category, byRank(list, (p) => p.tvl_usd));
  const result = new Map<string, { pct: number; scope: StandingScope }>();
  for (const p of universe) {
    const group = p.category !== null ? groups.get(p.category) : undefined;
    const ranks = p.category !== null ? groupRanks.get(p.category) : undefined;
    if (group !== undefined && ranks !== undefined) {
      const lambda = Math.min(1, group.length / MODEL.standing_blend_full_size);
      const pct = lambda * ranks.get(p.slug)! + (1 - lambda) * global.get(p.slug)!;
      result.set(p.slug, { pct, scope: lambda >= 1 ? 'category' : lambda <= 0 ? 'global' : 'blended' });
    } else {
      result.set(p.slug, { pct: global.get(p.slug)!, scope: 'global' });
    }
  }
  return result;
}

/** The clipped log-return one protocol's week compresses to, in [-1, 1]; null when unreported. */
export function clippedLogReturn(change: number | null): number | null {
  if (change === null) return null;
  const ratio = Math.min(MODEL.growth_ratio_cap, Math.max(MODEL.growth_ratio_floor, 1 + change / 100));
  return Math.log(ratio) / Math.log(2);
}

/** Each protocol's percentile of clipped log-return across the universe: growth quality as a rank. */
export function growthPercentiles(universe: SnapshotProtocol[]): Map<string, number> {
  const withData = universe.filter((p) => p.change_7d !== null);
  const sorted = [...withData].sort((a, b) => clippedLogReturn(a.change_7d)! - clippedLogReturn(b.change_7d)! || (a.slug < b.slug ? -1 : 1));
  const out = new Map<string, number>();
  sorted.forEach((p, i) => out.set(p.slug, sorted.length <= 1 ? 0.5 : i / (sorted.length - 1)));
  return out;
}

/**
 * The data-credibility score Sq (0-100): how well the snapshot describes this protocol.
 * Completeness counts the nullable fields present; time consistency checks the record's
 * dates against the snapshot's own day; anomaly plausibility distrusts a weekly change
 * no real week explains; verification credits the house watchlist's independent rule.
 */
export function credibilityFor(p: SnapshotProtocol, asOf: string, age: number | null, onWatchlist: boolean): number {
  const present = [p.category !== null, p.change_7d !== null, p.listed_at !== null].filter(Boolean).length;
  const completeness = present / 3;
  const timeConsistency = p.listed_at === null ? 0.5 : p.listed_at <= asOf ? 1 : 0;
  const change = p.change_7d === null ? null : Math.abs(p.change_7d);
  const anomaly = change === null ? 0.5 : change <= 50 ? 1 : change <= 200 ? 0.6 : 0.2;
  const verification = onWatchlist ? 1 : age === null ? 0.4 : age >= 365 ? 0.7 : age >= 180 ? 0.55 : 0.4;
  return Math.round(100 * (0.35 * completeness + 0.25 * timeConsistency + 0.25 * anomaly + 0.15 * verification));
}

/** The token-evidence tier: how strongly this snapshot supports 'records no token'. */
export function evidenceFor(p: SnapshotProtocol, age: number | null, onWatchlist: boolean): 'confirmed' | 'likely' | 'unverified' {
  if (onWatchlist) return 'confirmed';
  if (age !== null && age >= 365 && p.category !== null) return 'likely';
  return 'unverified';
}

/** The five-dimension radar score: each 0-100, plus the weighted composite. */
export interface DimensionScores {
  size: number;
  growth: number;
  maturity: number;
  breadth: number;
  credibility: number;
  composite: number;
}

/** What a row's farm plan costs, graded: the capital, its band and the plan's complexity. */
export interface FarmCost {
  capital_usd: number;
  band: 'micro' | 'small' | 'standard';
  complexity: 'low' | 'medium';
}

/** One row of board.json. */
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
  token_evidence: 'confirmed' | 'likely' | 'unverified';
  age_days: number | null;
  implied_value_usd: number;
  tags: string[];
  risk_level: 'high' | 'medium' | 'low';
  score: DimensionScores;
  farm_cost: FarmCost;
  model: {
    category_multiple: number;
    multiple_samples: number;
    base_value_usd: number;
    growth_pct: number | null;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    standing_multiplier: number;
    credibility_multiplier: number;
    category_pct: number;
    standing_scope: StandingScope;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact form of one board row: the board row's own fields, farm plan included. */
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
  token_evidence: 'confirmed' | 'likely' | 'unverified';
  tags: string[];
  risk_level: 'high' | 'medium' | 'low';
  score: DimensionScores;
  farm_cost: FarmCost;
  farm_steps: string[];
  category_multiple: number;
  multiple_samples: number;
  base_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  standing_multiplier: number;
  credibility_multiplier: number;
  category_pct: number;
  standing_scope: StandingScope;
}

/** A protocol that already trades: shown at the market's own value, never the model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  calibration: Calibration;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** Whole days from `listedAt` to `asOf`, never negative; null when a date is missing or unreadable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** A protocol records no token when all three token fields are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** The board may rank a protocol that records no token, is not an exchange and is not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED_NAME.test(p.name);
}

/** The segmented maturity utility: cold start, climb, golden window, then the zombie decay. */
export function maturityFor(age: number | null): number {
  if (age === null) return MODEL.unknown_age_multiplier;
  if (age < 90) return 0.6;
  if (age < 180) return 0.75;
  if (age < 365) return 0.9;
  if (age <= 1460) return 1;
  if (age <= 2190) return 0.93;
  return 0.85;
}

/** The signal tags one protocol's record earns, in a fixed order so output is stable. */
export function tagsFor(p: SnapshotProtocol, age: number | null, standing: { pct: number; scope: StandingScope }): string[] {
  const tags: string[] = [];
  const change = p.change_7d;
  if (change !== null && change >= 50) tags.push('spike-up');
  if (change !== null && change <= -30) tags.push('sharp-drop');
  if (change !== null && change >= 2 && change <= 25) tags.push('steady-growth');
  if (change === null) tags.push('no-momentum-data');
  if (age !== null && age < 180) tags.push('young');
  if (age !== null && age >= 365 && age <= 1460) tags.push('golden-window');
  if (age !== null && age > 1460) tags.push('veteran');
  if (age !== null && age > 2190 && change !== null && Math.abs(change) < 2) tags.push('stale');
  if (age === null) tags.push('age-unknown');
  if (p.chains.length === 1) tags.push('single-chain');
  if (p.chains.length >= 5) tags.push('multi-chain');
  if (standing.scope !== 'global' && standing.pct >= 0.9) tags.push('category-leader');
  if (p.category === null) tags.push('uncategorised');
  return tags;
}

/** The risk level the tags add up to: any hot flag makes the row high, a calm golden record low. */
export function riskFor(tags: string[]): 'high' | 'medium' | 'low' {
  if (tags.includes('spike-up') || tags.includes('sharp-drop') || tags.includes('young')) return 'high';
  if (tags.includes('golden-window') && (tags.includes('steady-growth') || tags.includes('category-leader'))) return 'low';
  return 'medium';
}

/** The context one protocol is scored in: its standing, its growth rank, its watchlist seat. */
export interface ScoreContext {
  standing: { pct: number; scope: StandingScope };
  growthPct: number | null;
  onWatchlist: boolean;
}

/** The full scoring of one protocol: every multiplier, the five dimensions, the tags, the risk. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  table: MultipleTable,
  ctx: ScoreContext,
): {
  implied: number;
  multiple: CategoryMultiple;
  baseValue: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  standingMult: number;
  credibilityMult: number;
  age: number | null;
  tags: string[];
  risk: 'high' | 'medium' | 'low';
  score: DimensionScores;
  evidence: 'confirmed' | 'likely' | 'unverified';
} {
  const multiple = multipleFor(p, table);
  const baseValue = p.tvl_usd * multiple.multiple;
  const t = clippedLogReturn(p.change_7d);
  const growthMult = 1 + MODEL.growth_weight * (t ?? 0);
  const age = ageDays(asOf, p.listed_at);
  const maturityMult = maturityFor(age);
  const extraChains = Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_extra_chains);
  const breadthMult = 1 + extraChains * MODEL.breadth_per_extra_chain;
  const standingMult = MODEL.standing_base + MODEL.standing_range * ctx.standing.pct;
  const sq = credibilityFor(p, asOf, age, ctx.onWatchlist);
  const credibilityMult = MODEL.credibility_floor + (MODEL.credibility_range * sq) / 100;
  const tags = tagsFor(p, age, ctx.standing);
  // The five dimensions: a missing input shrinks its dimension toward neutral 50 by q.
  const size = Math.round(100 * ctx.standing.pct);
  const growth = ctx.growthPct === null ? 50 : Math.round(100 * ctx.growthPct);
  const maturity = age === null ? 50 : Math.round(100 * maturityMult);
  const breadth = Math.round(100 * (extraChains / MODEL.breadth_max_extra_chains));
  const composite = Math.round(
    SCORE_WEIGHTS.size * size +
      SCORE_WEIGHTS.growth * growth +
      SCORE_WEIGHTS.maturity * maturity +
      SCORE_WEIGHTS.breadth * breadth +
      SCORE_WEIGHTS.credibility * sq,
  );
  const implied = Math.max(1, Math.round(baseValue * growthMult * maturityMult * breadthMult * standingMult * credibilityMult));
  return {
    implied,
    multiple,
    baseValue,
    growthMult,
    maturityMult,
    breadthMult,
    standingMult,
    credibilityMult,
    age,
    tags,
    risk: riskFor(tags),
    score: { size, growth, maturity, breadth, credibility: sq, composite },
    evidence: evidenceFor(p, age, ctx.onWatchlist),
  };
}

/** The first chain a protocol names, or a neutral phrase for the farm plan. */
function firstChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one farm position needs, tiered by the protocol's own TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 200;
  if (tvl >= 100_000_000) return 100;
  if (tvl >= 10_000_000) return 60;
  return 40;
}

/** How long a position should rest, from the protocol's age: younger records earn a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 90) return 75;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The one hands-on action a category asks of a farmer, in plain words. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC as collateral in ${p.name} on ${chain} and leave the position untouched. Cost: $${capital} of capital plus about $5 of gas. Time: about 15 minutes.`;
  }
  if (c.includes('dex') || c.includes('liquidity')) {
    return `Add $${capital} of liquidity to the busiest ${p.name} pool on ${chain} and keep the LP position open. Cost: $${capital} of capital plus about $5 of gas. Time: about 15 minutes.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${p.name} and make one transfer on the far side. Cost: $${capital} of capital plus about $4 of bridge and gas fees. Time: about 20 minutes.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the base asset through ${p.name} on ${chain} and keep the receipt token in the same wallet. Cost: $${capital} of capital plus about $3 of gas. Time: about 10 minutes.`;
  }
  if (c.includes('derivative') || c.includes('perpetual')) {
    return `Deposit $${capital} of USDC as margin on ${p.name} and hold one small position overnight each week. Cost: $${capital} of capital plus trading fees of about $2 a week. Time: about 15 minutes.`;
  }
  if (c.includes('yield') || c.includes('curator') || c.includes('allocator')) {
    return `Deposit $${capital} into the main ${p.name} vault on ${chain} and leave the shares unclaimed. Cost: $${capital} of capital plus about $4 of gas. Time: about 10 minutes.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of the yield asset ${p.name} offers on ${chain} and hold it in the farming wallet. Cost: $${capital} of capital plus about $4 of gas. Time: about 10 minutes.`;
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open. Cost: $${capital} of capital plus about $4 of gas. Time: about 10 minutes.`;
}

/** What the row's risk level tells the farmer to do about it, in one sentence. */
function riskSentence(risk: 'high' | 'medium' | 'low', tags: string[]): string {
  const named = tags.length > 0 ? tags.join(', ') : 'none';
  if (risk === 'high') {
    return `This row carries the flags ${named}: treat it as a speculative ticket — test size only, and re-check the position every week.`;
  }
  if (risk === 'low') {
    return `This row carries the flags ${named}: the steadier end of this board, but re-check the position weekly all the same.`;
  }
  return `This row carries the flags ${named}: keep the position modest and re-check it every week.`;
}

/** What a row's farm plan costs: the capital after the risk sizing, its band, its complexity. */
export function farmCost(p: SnapshotProtocol, risk: 'high' | 'medium' | 'low'): FarmCost {
  const base = capitalFor(p.tvl_usd);
  const capital = risk === 'high' ? Math.max(20, Math.round(base / 2 / 10) * 10) : base;
  const c = (p.category ?? '').toLowerCase();
  return {
    capital_usd: capital,
    band: capital <= 20 ? 'micro' : capital <= 50 ? 'small' : 'standard',
    complexity: c.includes('bridge') || c.includes('derivative') || c.includes('perpetual') ? 'medium' : 'low',
  };
}

/**
 * A protocol's farm plan: five steps sized and worded from its own record — the capital
 * halves on a high-risk row, a multi-chain row names the chains to choose between, and
 * the last step reads the row's flags back to the farmer before they commit more.
 */
export function farmSteps(p: SnapshotProtocol, scored: { age: number | null; tags: string[]; risk: 'high' | 'medium' | 'low' }): string[] {
  const chain = firstChain(p);
  const capital = farmCost(p, scored.risk).capital_usd;
  const hold = holdDaysFor(scored.age);
  const action = actionFor(p, capital, chain);
  const chainChoice =
    p.chains.length >= 3
      ? ` It also runs on ${p.chains.length} chains in all (${p.chains.slice(0, 3).join(', ')} shown first); use whichever charges the least gas.`
      : '';
  return [
    `Open ${p.name}'s app from the link on its official site and connect a fresh wallet that holds only farming funds. Cost: no deposit yet, under $2 of gas for the first approval. Time: about 10 minutes.`,
    `${action}${chainChoice}`,
    `Repeat one small interaction every week — a deposit, a swap or a rewards-page check-in — so the wallet shows steady, ordinary use. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, across at least two weekly snapshots of the protocol's own points or rewards page. Cost: the $${capital} stays deposited. Time: ${hold} days.`,
    `${riskSentence(scored.risk, scored.tags)} Nothing in this plan promises an airdrop, and no step asks for wash trading or a contract approval you have not read. Before exiting, screenshot the position and write every transaction hash into a farm log. Cost: nothing. Time: about 5 minutes.`,
  ];
}

/** The ranked board and the multiple table it was scored with, in one pass. */
function buildBoardScored(snapshot: Snapshot): { board: BoardRow[]; table: MultipleTable } {
  const table = measureMultiples(snapshot);
  const universe = snapshot.protocols.filter(isRankable);
  const standings = categoryPercentiles(universe);
  const growthPcts = growthPercentiles(universe);
  const watchSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const standing = standings.get(p.slug) ?? { pct: 0.5, scope: 'global' as const };
    const ctx: ScoreContext = {
      standing,
      growthPct: growthPcts.get(p.slug) ?? null,
      onWatchlist: watchSet.has(p.slug),
    };
    return { p, standing, v: scoreProtocol(p, snapshot.as_of, table, ctx) };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const board = scored.map((s, i) => ({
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
    token_evidence: s.v.evidence,
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    tags: s.v.tags,
    risk_level: s.v.risk,
    score: s.v.score,
    farm_cost: farmCost(s.p, s.v.risk),
    model: {
      category_multiple: round4(s.v.multiple.multiple),
      multiple_samples: s.v.multiple.samples,
      base_value_usd: Math.round(s.v.baseValue),
      growth_pct: s.p.change_7d,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      breadth_multiplier: round4(s.v.breadthMult),
      standing_multiplier: round4(s.v.standingMult),
      credibility_multiplier: round4(s.v.credibilityMult),
      category_pct: round4(s.standing.pct),
      standing_scope: s.standing.scope,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v),
  }));
  return { board, table };
}

/** The ranked board: every watchlist protocol, then the early rows below the floor, best value first. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  return buildBoardScored(snapshot).board;
}

/** The already-trading protocols, largest market cap first, for the dashboard's live strip. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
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

/** The board plus everything the dashboard renders, in one pass. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, table } = buildBoardScored(snapshot);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    calibration: table.calibration,
    watchlist: [...snapshot.watchlist],
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: 0,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      token_evidence: r.token_evidence,
      tags: r.tags,
      risk_level: r.risk_level,
      score: r.score,
      farm_cost: r.farm_cost,
      farm_steps: r.farm_steps,
      category_multiple: r.model.category_multiple,
      multiple_samples: r.model.multiple_samples,
      base_value_usd: r.model.base_value_usd,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      breadth_multiplier: r.model.breadth_multiplier,
      standing_multiplier: r.model.standing_multiplier,
      credibility_multiplier: r.model.credibility_multiplier,
      category_pct: r.model.category_pct,
      standing_scope: r.model.standing_scope,
    })),
    live: liveRows(snapshot),
  };
  radar.live_size = radar.live.length;
  return { board, radar };
}

/** Why a board breaks the gate's shape, or null when it stands: coverage, ranks, order, values, steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} reads ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row carries the same implied value: the board ranks nothing';
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
  }
  return null;
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** The dashboard's dataset as one script the page loads: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
