// The radar's valuation model, version 4.1: one sealed snapshot in, one ranked board out.
//
// Every figure on the board is derived from the snapshot's own fields and nothing else:
// no clock, no randomness, no network, so two runs over the same snapshot are byte-identical.
//
//   implied = tvl_usd x category_multiple x growth_multiplier x maturity_multiplier
//             x breadth_multiplier x standing_multiplier x credibility_multiplier
//
//   rank value = launch propensity x implied value, when the propensity model below
//                clears its pre-registered bar (5-fold CV AUC >= 0.60, fixed in this
//                file and in the README before any result was read); otherwise the
//                rank value is the implied value alone, exactly as version 3 ranked,
//                and the README discloses the measured AUC either way.
//
//   category_multiple   the observed mcap/TVL proxy, MEASURED from this snapshot, not
//                       chosen: the median market-cap/TVL ratio of the protocols in the
//                       same category whose token already trades with a recorded market
//                       cap, shrunk toward the global median by sample size (k = 6) in
//                       log space — a geometric blend, since ratios are right-skewed —
//                       and clamped to [0.02, 1.5]. A category with no trading sample uses
//                       the global median. In this snapshot 128 trading protocols carry
//                       a positive market cap; the global median of their ratios is
//                       ~0.21. It is an observed relationship among protocols that
//                       already issued, not a prediction of what an unissued protocol's
//                       market cap will be. Multiples are rounded to 4 decimals at
//                       measurement, so the printed multiple reproduces the printed base.
//                       Version 4.1 lets a size-conditional challenger replace this
//                       constant per category — log(mcap) = a_category + b · log(TVL),
//                       the multiple read off the fitted line at the protocol's own
//                       TVL — but only on the pre-registered evidence that it predicts
//                       held-out issuers better (see measureValuation and README
//                       Rule B); when it serves, the per-row multiple below is that
//                       line's value at the row's TVL, and the table's calibration
//                       records the slope and the comparison that admitted it.
//   growth_multiplier   a log-return on the 7-day TVL change, clipped to the ratio band
//                       [0.5, 2], so one wild week cannot dominate: 1 + 0.45 x ln(ratio) /
//                       ln(2) — taken not on the raw clipped return but on the return
//                       after TVL-adjusted growth shrinkage: the clipped return is
//                       pulled toward its category's (shrunk) median by a factor alpha
//                       between 0.5 and 1, where alpha grows with the protocol's TVL
//                       against its category's 75th-percentile TVL, so a huge week on
//                       a tiny TVL — a few thousand dollars in or out — counts for
//                       less than the same week at category scale, and every protocol
//                       keeps at least half of its own signal. The snapshot carries
//                       this one change and no daily series, so the model clips and
//                       shrinks extremes; it does not claim to detect one-day pulses,
//                       and says so wherever the figure is shown. An unreported change
//                       scores a neutral 1 and is flagged, not faked. The same shrunk
//                       category statistics give each row a robust z-score, and the
//                       spike tags below are read off it: a move is a category spike
//                       only when it is extreme against its own category, not merely
//                       large in absolute terms.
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
//                       Chain names are normalised (trimmed, de-duplicated ignoring
//                       case, sorted) before anything counts them. Beside the score,
//                       each row also carries a chain footprint — a display-only
//                       percentile of the summed weights of its eight heaviest chains,
//                       a chain's weight being 0.5 + 0.5 x the share of the snapshot's
//                       protocols that name it. It is a weighted footprint from
//                       chain-name coverage only, not a TVL concentration measure,
//                       and it never enters the score.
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
// blended category/field percentile of the shrunk log-return), maturity (the segmented utility x 100),
// breadth (capped extra chains x 10) and credibility Sq = 100 x (0.35 completeness +
// 0.25 time consistency + 0.25 anomaly plausibility + 0.15 verification). A dimension
// whose input is missing is shrunk toward neutral 50 by its data quality q — missing
// data is reported as unknown, never scored as zero. The board ranks by rank value
// (propensity x implied, when the propensity model is active); the radar score is
// the reader's diagnostic, and the dashboard can sort by it.
//
// Token evidence is tiered, and the words are kept honest: 'confirmed' means the house
// watchlist's own rule and all three token fields agree the snapshot records no token;
// 'likely' a long, categorised record with no token recorded; 'unverified' a thin or
// young record. None of them is proof a token does not exist — DefiLlama's record is
// the only witness here. Each row also carries the evidence as an explicit score,
// token_evidence_score = 0.6 x (a positive market cap is recorded) + 0.3 x (a Gecko
// id is recorded) + 0.1 x (a symbol is recorded): the strength of the evidence that a
// token EXISTS, so a pre-token row reads 0 — no token evidence recorded — and the
// number can never be mistaken for a launch probability. The implied value is a
// heuristic, not a market valuation.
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
  growth_stats_shrink_k: 6,
  growth_stats_min_samples: 5,
  growth_p75_min_samples: 10,
  growth_shrink_alpha_floor: 0.5,
  mad_scale_floor: 0.139762,
  spike_z: 3.5,
  outperformer_z: 2.5,
  crash_z: 3.5,
  footprint_top_k: 8,
  growth_outperformer_gap: 0.3,
  propensity_shrink_k: 6,
  propensity_l2: 1,
  propensity_step_size: 0.5,
  propensity_steps: 5000,
  propensity_folds: 5,
  propensity_auc_threshold: 0.6,
  size_prior_tau: 0.25,
  size_bootstrap_reps: 2000,
  size_fold_bootstrap_reps: 500,
  size_seed: 20261201,
  size_intercept_shrink_k: 6,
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
export const MODEL_VERSION = 'radar-xc-4.1';

/** How many pre-token protocols below the watchlist floor join the board, highest rank value first. */
export const EARLY_ROWS = 160;

/** How many already-trading protocols the dashboard's live strip carries. */
export const LIVE_ROWS = 24;

/** One measured observed mcap/TVL proxy: the value used, and the sample it was measured from. */
export interface CategoryMultiple {
  multiple: number;
  samples: number;
}

/** The calibration the multiples were measured with, printed on the dashboard. */
export interface Calibration {
  global_multiple: number;
  sample_size: number;
  categories_measured: number;
  /** Version 4.1: whether the size-conditional valuation (below) is the one in force. */
  size_adopted?: boolean;
  /** The shrunk log-log slope the size-conditional valuation uses, with its bootstrap interval. */
  size_b?: number;
  size_b_ci?: [number, number];
  /** The pre-registered adoption comparison: out-of-fold log-RMSE, constant vs size-conditional. */
  oof_rmse_constant?: number;
  oof_rmse_size?: number;
}

/** The measured multiples for one snapshot: by category, plus the global fallback. */
export interface MultipleTable {
  byCategory: Map<string, CategoryMultiple>;
  global: CategoryMultiple;
  calibration: Calibration;
  /** The size-conditional challenger (version 4.1), attached by measureValuation when it was fitted. */
  size?: SizeValuation;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The type-7 quantile of a sorted list: linear interpolation between the closest ranks. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next === undefined ? sorted[base]! : sorted[base]! + rest * (next - sorted[base]!);
}

/** The median absolute deviation from a list's median: the robust spread the z-scores use. */
function madOf(values: number[]): { med: number; mad: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const med = median(sorted);
  const devs = values.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  return { med, mad: median(devs) };
}

/** A category statistic pulled toward the global one by sample size, the multiples' own k. */
function shrunkStat(categoryValue: number, globalValue: number, n: number): number {
  return (n * categoryValue + MODEL.growth_stats_shrink_k * globalValue) / (n + MODEL.growth_stats_shrink_k);
}

/**
 * A protocol's chain names, normalised before anything counts or displays them:
 * trimmed, de-duplicated ignoring case (the first spelling seen is the one kept),
 * and sorted, so two spellings of one chain can never count as two chains.
 */
export function normalizeChains(chains: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of chains) {
    const name = raw.trim();
    if (name === '') continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()].sort((a, b) => {
    const la = a.toLowerCase();
    const lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
}

/**
 * The token-evidence score E (0-1): how strongly the snapshot's own fields say a token
 * EXISTS — 0.6 for a recorded positive market cap, 0.3 for a recorded Gecko id, 0.1 for
 * a recorded symbol. A pre-token row reads 0. It classifies evidence; it is not a
 * launch probability, and it never enters the score.
 */
export function evidenceScore(p: SnapshotProtocol): number {
  const has = (s: string | null) => s !== null && s.trim() !== '';
  return Math.round((0.6 * (p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0) + 0.3 * (has(p.gecko_id) ? 1 : 0) + 0.1 * (has(p.symbol) ? 1 : 0)) * 100) / 100;
}

/** How the multiples are measured: the knobs the sensitivity audit turns, one at a time. */
export interface MultipleOptions {
  k?: number;
  min?: number;
  max?: number;
  /** The per-category statistic: plain median, log-space median, or a 10% trimmed mean. */
  statistic?: 'median' | 'log-median' | 'trimmed-mean';
  /** How a category statistic is pulled toward the global one: geometric (log-space) or linear. */
  shrink?: 'geometric' | 'linear';
  /** A category whose samples are left out of the calibration entirely (leave-one-out audit). */
  excludeCategory?: string;
  /** Audit variant: no per-category multiples at all — every protocol reads the global figure. */
  forceGlobal?: boolean;
}

function statisticOf(sorted: number[], kind: 'median' | 'log-median' | 'trimmed-mean'): number {
  if (kind === 'log-median') {
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[mid]!;
    return Math.exp((Math.log(sorted[mid - 1]!) + Math.log(sorted[mid]!)) / 2);
  }
  if (kind === 'trimmed-mean') {
    const cut = Math.floor(sorted.length * 0.1);
    const kept = sorted.slice(cut, sorted.length - cut);
    if (kept.length === 0) return median(sorted);
    return kept.reduce((a, b) => a + b, 0) / kept.length;
  }
  return median(sorted);
}

/**
 * Measure the observed mcap/TVL proxy, per category, from the protocols in this
 * snapshot whose token already trades: the median of market cap over TVL, shrunk
 * toward the global median by the sample's size so a category with one wild sample
 * (a 400x outlier sits in this snapshot) cannot set its own price. The shrinkage is
 * a geometric blend — the weighted mean in log space — because ratios are right-
 * skewed: a linear blend lets the larger of the two medians dominate the pull. It is
 * an observed relationship among issued protocols, not a forecast of an unissued
 * one's value.
 */
export function measureMultiples(snapshot: Snapshot, opts: MultipleOptions = {}): MultipleTable {
  const k = opts.k ?? MODEL.multiple_shrink_k;
  const lo = opts.min ?? MODEL.multiple_min;
  const hi = opts.max ?? MODEL.multiple_max;
  const statistic = opts.statistic ?? 'median';
  const shrink = opts.shrink ?? 'geometric';
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (opts.excludeCategory !== undefined && p.category === opts.excludeCategory) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  all.sort((a, b) => a - b);
  const globalStat = all.length > 0 ? statisticOf(all, statistic) : 0.17;
  const clampMultiple = (n: number) => round4(Math.min(hi, Math.max(lo, n)));
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of ratiosByCategory) {
    if (opts.forceGlobal === true) break;
    if (opts.excludeCategory !== undefined && category === opts.excludeCategory) continue;
    ratios.sort((a, b) => a - b);
    const local = statisticOf(ratios, statistic);
    const n = ratios.length;
    const shrunk =
      shrink === 'geometric'
        ? Math.exp((n * Math.log(local) + k * Math.log(globalStat)) / (n + k))
        : (n * local + k * globalStat) / (n + k);
    byCategory.set(category, { multiple: clampMultiple(shrunk), samples: n });
  }
  return {
    byCategory,
    global: { multiple: clampMultiple(globalStat), samples: all.length },
    calibration: {
      global_multiple: clampMultiple(globalStat),
      sample_size: all.length,
      categories_measured: byCategory.size,
    },
  };
}

/** The multiple one protocol is scored with: its category's measured value, else the global. */
export function multipleFor(p: SnapshotProtocol, table: MultipleTable): CategoryMultiple {
  const samples =
    p.category !== null && table.byCategory.has(p.category) ? table.byCategory.get(p.category)!.samples : table.global.samples;
  if (table.size !== undefined && table.size.adopted) {
    return { multiple: round4(sizeMultipleRaw(table.size, p)), samples };
  }
  if (p.category !== null) {
    const measured = table.byCategory.get(p.category);
    if (measured !== undefined) return measured;
  }
  return table.global;
}

// ---------------------------------------------------------------------------
// The size-conditional valuation (version 4.1): the constant multiple's
// registered challenger. The scale check in the README showed the observed
// mcap/TVL ratio collapsing across the top TVL deciles, so this model prices a
// protocol off a line instead of a constant:
//
//   log(mcap) = a_category + b · log(TVL)
//
// fitted on the same calibration sample the constant multiple is measured from
// (the protocols that already trade). The slope b is a two-pass Theil–Sen
// estimate — pooled, then on category-demeaned log market cap — shrunk toward 1
// by precision weighting against a fixed prior scale (tau = 0.25), with the
// bootstrap standard error of b as the data's precision. Each category
// intercept is the median residual at the shrunk slope, pulled toward the
// global median residual with k = 6. A protocol's multiple is read off the line
// at its own TVL, with the TVL clipped to the calibration sample's [p5, p95]
// before the line is read — outside the range the sample measured, the multiple
// stops moving rather than extrapolating — and clamped to the same [0.02, 1.5]
// band the constant multiple uses.
//
// Adoption was registered before the fit (README, Rule B): both models are
// refit inside slug-dealt 5-fold cross-validation over the calibration sample,
// and the size-conditional form is adopted only if its out-of-fold log-RMSE is
// strictly smaller than the constant multiple's. The verdict travels with the
// table either way.
// ---------------------------------------------------------------------------

/** A fitted size-conditional valuation, with the evidence that decided its adoption. */
export interface SizeValuation {
  /** The Theil–Sen slope before shrinkage. */
  bRaw: number;
  /** The shrunk slope the valuation uses. */
  b: number;
  /** The bootstrap standard error of the slope. */
  bSe: number;
  /** The bootstrap percentile 95% interval of the slope. */
  bCi: [number, number];
  /** Per-category intercepts in log space, shrunk toward the global intercept. */
  intercepts: Map<string, number>;
  /** The global intercept: the median residual at the shrunk slope. */
  globalIntercept: number;
  /** Calibration samples per category. */
  samplesByCategory: Map<string, number>;
  /** The median calibration TVL per category, for the dashboard's calibration panel. */
  categoryMedianTvl: Map<string, number>;
  globalMedianTvl: number;
  tvlP5: number;
  tvlP95: number;
  samples: number;
  /** Out-of-fold log-RMSE of the constant multiple on the same folds (NaN when the audit skipped it). */
  oofRmseConstant: number;
  /** Out-of-fold log-RMSE of this size-conditional form. */
  oofRmseSize: number;
  /** Whether this valuation is the one in force. */
  adopted: boolean;
}

/** The calibration sample both valuations are measured from: a recorded positive market cap over a positive TVL. */
export function calibrationRows(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** The Theil–Sen slope of y on x: the median pairwise slope, skipping vertical pairs. */
function theilSen(xs: number[], ys: number[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = xs[j]! - xs[i]!;
      if (dx !== 0) slopes.push((ys[j]! - ys[i]!) / dx);
    }
  }
  if (slopes.length === 0) return 1;
  slopes.sort((a, b) => a - b);
  return median(slopes);
}

/** One two-pass Theil–Sen slope for log(mcap) on log(TVL): pooled, then on category-demeaned log market cap. */
function sizeSlope(rows: SnapshotProtocol[]): number {
  const xs = rows.map((p) => Math.log(p.tvl_usd));
  const ys = rows.map((p) => Math.log(p.mcap_usd!));
  const b1 = theilSen(xs, ys);
  const residByCat = new Map<string, number[]>();
  const residAll: number[] = [];
  rows.forEach((p, i) => {
    const r = ys[i]! - b1 * xs[i]!;
    residAll.push(r);
    const key = p.category ?? '';
    const list = residByCat.get(key) ?? [];
    list.push(r);
    residByCat.set(key, list);
  });
  const sortedAll = [...residAll].sort((a, b) => a - b);
  const globalMed = median(sortedAll);
  const catMed = new Map<string, number>();
  for (const [key, list] of residByCat) catMed.set(key, median([...list].sort((a, b) => a - b)));
  const demeaned = rows.map((p, i) => ys[i]! - (catMed.get(p.category ?? '') ?? globalMed));
  return theilSen(xs, demeaned);
}

/** Fit the size-conditional valuation on calibration rows: slope, its bootstrap, shrunk intercepts. */
export function fitSizeValuation(
  rows: SnapshotProtocol[],
  opts: { bootstrapReps?: number; seed?: number } = {},
): Omit<SizeValuation, 'oofRmseConstant' | 'oofRmseSize' | 'adopted'> {
  const reps = opts.bootstrapReps ?? MODEL.size_bootstrap_reps;
  const seed = opts.seed ?? MODEL.size_seed;
  const bRaw = sizeSlope(rows);
  const rand = mulberry32(seed);
  const boots: number[] = [];
  for (let r = 0; r < reps; r++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < rows.length; i++) sample.push(rows[Math.floor(rand() * rows.length)]!);
    boots.push(sizeSlope(sample));
  }
  boots.sort((a, b) => a - b);
  const bMean = boots.reduce((s, v) => s + v, 0) / Math.max(1, boots.length);
  const bSe = Math.sqrt(boots.reduce((s, v) => s + (v - bMean) ** 2, 0) / Math.max(1, boots.length));
  const tau = MODEL.size_prior_tau;
  const b =
    bSe > 0 && Number.isFinite(bSe)
      ? (bRaw / (bSe * bSe) + 1 / (tau * tau)) / (1 / (bSe * bSe) + 1 / (tau * tau))
      : bRaw;
  const residuals = rows.map((p) => Math.log(p.mcap_usd!) - b * Math.log(p.tvl_usd));
  const globalIntercept = median([...residuals].sort((a, b) => a - b));
  const residByCat = new Map<string, number[]>();
  const tvlByCat = new Map<string, number[]>();
  const samplesByCategory = new Map<string, number>();
  rows.forEach((p, i) => {
    if (p.category === null) return;
    const rl = residByCat.get(p.category) ?? [];
    rl.push(residuals[i]!);
    residByCat.set(p.category, rl);
    const tl = tvlByCat.get(p.category) ?? [];
    tl.push(p.tvl_usd);
    tvlByCat.set(p.category, tl);
    samplesByCategory.set(p.category, (samplesByCategory.get(p.category) ?? 0) + 1);
  });
  const k = MODEL.size_intercept_shrink_k;
  const intercepts = new Map<string, number>();
  const categoryMedianTvl = new Map<string, number>();
  for (const [category, list] of residByCat) {
    const med = median([...list].sort((a, b) => a - b));
    intercepts.set(category, (list.length * med + k * globalIntercept) / (list.length + k));
    categoryMedianTvl.set(category, median([...tvlByCat.get(category)!].sort((a, b) => a - b)));
  }
  const tvls = rows.map((p) => p.tvl_usd).sort((a, b) => a - b);
  return {
    bRaw,
    b,
    bSe,
    bCi: [quantile(boots, 0.025), quantile(boots, 0.975)],
    intercepts,
    globalIntercept,
    samplesByCategory,
    categoryMedianTvl,
    globalMedianTvl: median(tvls),
    tvlP5: quantile(tvls, 0.05),
    tvlP95: quantile(tvls, 0.95),
    samples: rows.length,
  };
}

/** The size-conditional multiple for one protocol, unrounded: the fitted line read at its (clipped) TVL, band-clamped. */
export function sizeMultipleRaw(fit: Omit<SizeValuation, 'oofRmseConstant' | 'oofRmseSize' | 'adopted'>, p: SnapshotProtocol): number {
  const a = (p.category !== null ? fit.intercepts.get(p.category) : undefined) ?? fit.globalIntercept;
  const t = Math.min(fit.tvlP95, Math.max(fit.tvlP5, Math.max(1, p.tvl_usd)));
  const eff = Math.exp(a + (fit.b - 1) * Math.log(t));
  return Math.min(MODEL.multiple_max, Math.max(MODEL.multiple_min, eff));
}

/**
 * The registered adoption comparison: slug-dealt 5-fold cross-validation over the
 * calibration sample, both valuations refit per fold (the fold-internal slope
 * shrinkage uses fewer bootstrap resamples, same prior), pooled out-of-fold
 * log-RMSE for each.
 */
export function valuationOof(snapshot: Snapshot, multipleOpts: MultipleOptions = {}): { constant: number; size: number } {
  const rows = [...calibrationRows(snapshot)].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const folds = MODEL.propensity_folds;
  let constSq = 0;
  let sizeSq = 0;
  let n = 0;
  for (let f = 0; f < folds; f++) {
    const train = rows.filter((_, i) => i % folds !== f);
    const held = rows.filter((_, i) => i % folds === f);
    if (held.length === 0) continue;
    const trainSnapshot: Snapshot = { ...snapshot, protocols: train };
    const table = measureMultiples(trainSnapshot, multipleOpts);
    const fit = fitSizeValuation(train, { bootstrapReps: MODEL.size_fold_bootstrap_reps, seed: MODEL.size_seed + f });
    for (const p of held) {
      const y = Math.log(p.mcap_usd!);
      const predConst = Math.log(Math.max(1, p.tvl_usd * multipleFor(p, table).multiple));
      const predSize = Math.log(Math.max(1, p.tvl_usd * sizeMultipleRaw(fit, p)));
      constSq += (y - predConst) ** 2;
      sizeSq += (y - predSize) ** 2;
      n++;
    }
  }
  return { constant: Math.sqrt(constSq / Math.max(1, n)), size: Math.sqrt(sizeSq / Math.max(1, n)) };
}

const valuationCache = new WeakMap<Snapshot, Map<string, MultipleTable>>();

/**
 * Measure the valuation the board is scored with: the constant multiple, the
 * size-conditional challenger fitted beside it, and the registered adoption rule
 * applied (mode 'size' forces the challenger, for audits; 'auto' follows the
 * rule). Cached per snapshot and options — the function is pure, and the audit
 * tooling re-runs the board many times over one snapshot.
 */
export function measureValuation(
  snapshot: Snapshot,
  multipleOpts: MultipleOptions = {},
  mode: 'auto' | 'size' = 'auto',
  opts: { bootstrapReps?: number; skipOof?: boolean } = {},
): MultipleTable {
  const key = JSON.stringify([multipleOpts, mode, opts.bootstrapReps ?? null, opts.skipOof === true]);
  let perSnapshot = valuationCache.get(snapshot);
  if (perSnapshot === undefined) {
    perSnapshot = new Map();
    valuationCache.set(snapshot, perSnapshot);
  }
  const cached = perSnapshot.get(key);
  if (cached !== undefined) return cached;
  const table = measureMultiples(snapshot, multipleOpts);
  const rows = calibrationRows(snapshot);
  if (rows.length >= 10) {
    const fit = fitSizeValuation(rows, { bootstrapReps: opts.bootstrapReps });
    const oof = opts.skipOof === true ? { constant: Number.NaN, size: Number.NaN } : valuationOof(snapshot, multipleOpts);
    const adopted = mode === 'size' ? true : oof.size < oof.constant;
    const size: SizeValuation = { ...fit, oofRmseConstant: oof.constant, oofRmseSize: oof.size, adopted };
    table.size = size;
    table.calibration.size_adopted = adopted;
    table.calibration.size_b = Math.round(fit.b * 10000) / 10000;
    table.calibration.size_b_ci = [Math.round(fit.bCi[0] * 10000) / 10000, Math.round(fit.bCi[1] * 10000) / 10000];
    table.calibration.oof_rmse_constant = Math.round(oof.constant * 10000) / 10000;
    table.calibration.oof_rmse_size = Math.round(oof.size * 10000) / 10000;
    if (adopted) {
      const atGlobalMedian: SnapshotProtocol = {
        slug: '',
        name: '',
        category: null,
        chains: [],
        tvl_usd: fit.globalMedianTvl,
        change_7d: null,
        mcap_usd: null,
        listed_at: null,
        gecko_id: null,
        symbol: null,
      };
      table.calibration.global_multiple = round4(sizeMultipleRaw(size, atGlobalMedian));
      for (const [category, entry] of table.byCategory) {
        const medTvl = fit.categoryMedianTvl.get(category);
        if (medTvl !== undefined) {
          entry.multiple = round4(sizeMultipleRaw(size, { ...atGlobalMedian, category, tvl_usd: medTvl }));
        }
      }
    }
  }
  perSnapshot.set(key, table);
  return table;
}

// ---------------------------------------------------------------------------
// The launch-propensity model: does this snapshot's record let a protocol that
// already issued be told apart from one that has not? A five-parameter logistic
// regression (intercept, log TVL, log record age, the category's shrunk issuance
// rate, and the size x age interaction), trained by fixed-iteration full-batch
// gradient descent — no randomness anywhere, so two runs train identical weights.
//
// The label is mcap > 0: 128 positives against 630 unlabelled rows. That is a
// positive-unlabelled problem, and the model is read with that limit stated
// wherever its output is shown: it measures how much a row RESEMBLES the
// protocols that already issued, which is not the same as whether it will issue,
// and the issued sample's TVL itself carries token-incentive inflation.
//
// The decision rule was fixed before the model was run (here and in the README):
// the propensity enters the ranking — rank value = propensity x implied value —
// only if the stratified 5-fold cross-validated AUC reaches 0.60. Below that,
// the board ranks by implied value alone and the README discloses the measured
// AUC as a negative result. Category issuance rates and feature standardisation
// are recomputed inside every training fold, so no held-out label leaks into a
// fold's features; the age imputation median uses record dates only, never labels.
// ---------------------------------------------------------------------------

/** The deterministic PRNG the bootstrap and backtest audits use: mulberry32, seeded, so every resample is reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A percentile bootstrap 95% interval for an AUC, over resamples of the scored pairs (fixed seed, so it reproduces). */
export function bootstrapAucCi(scored: { score: number; y: number }[], reps = 2000, seed = 20261201): { lo: number; hi: number } {
  if (scored.length === 0) return { lo: 0.5, hi: 0.5 };
  const rand = mulberry32(seed);
  const aucs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const sample: { score: number; y: number }[] = [];
    for (let i = 0; i < scored.length; i++) sample.push(scored[Math.floor(rand() * scored.length)]!);
    aucs.push(aucOf(sample));
  }
  aucs.sort((a, b) => a - b);
  return { lo: quantile(aucs, 0.025), hi: quantile(aucs, 0.975) };
}

/** Whether a protocol's record says it already issued: a positive market cap is recorded. */
export function hasIssued(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0;
}

/** The shrunk issuance rate of one category within a row set: positives pulled toward the set's global rate, k = 6. */
function issuanceRate(rows: SnapshotProtocol[], category: string | null, globalRate: number): number {
  if (category === null) return globalRate;
  let n = 0;
  let pos = 0;
  for (const p of rows) {
    if (p.category !== category) continue;
    n++;
    if (hasIssued(p)) pos++;
  }
  if (n === 0) return globalRate;
  return (pos + MODEL.propensity_shrink_k * globalRate) / (n + MODEL.propensity_shrink_k);
}

/** A trained propensity model: everything needed to score one more protocol from the same universe. */
export interface TrainedPropensity {
  weights: number[];
  mean: number[];
  std: number[];
  rateRows: SnapshotProtocol[];
  globalRate: number;
  medianAgeDays: number;
  /** Audit variant: score every row at the global issuance rate, dropping the category-rate feature. */
  noCategoryRate: boolean;
}

function rawPropensityFeatures(p: SnapshotProtocol, medianAgeDays: number, rate: number, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at) ?? medianAgeDays;
  return [Math.log(Math.max(1, p.tvl_usd)), Math.log(1 + age / 365.25), rate];
}

export function trainPropensityOn(
  rows: SnapshotProtocol[],
  asOf: string,
  medianAgeDays: number,
  opts: { noCategoryRate?: boolean } = {},
): TrainedPropensity {
  const positives = rows.filter(hasIssued).length;
  const globalRate = rows.length > 0 ? positives / rows.length : 0;
  const rateOf = (p: SnapshotProtocol) => (opts.noCategoryRate === true ? globalRate : issuanceRate(rows, p.category, globalRate));
  const raws = rows.map((p) => rawPropensityFeatures(p, medianAgeDays, rateOf(p), asOf));
  const mean = [0, 1, 2].map((j) => raws.reduce((a, r) => a + r[j]!, 0) / Math.max(1, raws.length));
  const std = [0, 1, 2].map((j) => {
    const v = raws.reduce((a, r) => a + (r[j]! - mean[j]!) ** 2, 0) / Math.max(1, raws.length);
    const s = Math.sqrt(v);
    return s > 0 ? s : 1;
  });
  const design = raws.map((r) => {
    const z = [0, 1, 2].map((j) => (r[j]! - mean[j]!) / std[j]!);
    return [1, z[0]!, z[1]!, z[2]!, z[0]! * z[1]!];
  });
  const y = rows.map((p) => (hasIssued(p) ? 1 : 0));
  const w = [0, 0, 0, 0, 0];
  const n = Math.max(1, rows.length);
  for (let step = 0; step < MODEL.propensity_steps; step++) {
    const grad = [0, 0, 0, 0, 0];
    for (let i = 0; i < rows.length; i++) {
      const x = design[i]!;
      let logit = 0;
      for (let j = 0; j < 5; j++) logit += w[j]! * x[j]!;
      const pred = 1 / (1 + Math.exp(-logit));
      const err = pred - y[i]!;
      for (let j = 0; j < 5; j++) grad[j]! += (err * x[j]!) / n;
    }
    for (let j = 1; j < 5; j++) grad[j]! += (MODEL.propensity_l2 / n) * w[j]!;
    for (let j = 0; j < 5; j++) w[j]! -= MODEL.propensity_step_size * grad[j]!;
  }
  return { weights: w, mean, std, rateRows: rows, globalRate, medianAgeDays, noCategoryRate: opts.noCategoryRate === true };
}

/** One protocol's propensity under a trained model: a probability-shaped resemblance score in (0, 1). */
export function propensityScore(model: TrainedPropensity, p: SnapshotProtocol, asOf: string): number {
  const rate = model.noCategoryRate ? model.globalRate : issuanceRate(model.rateRows, p.category, model.globalRate);
  const raw = rawPropensityFeatures(p, model.medianAgeDays, rate, asOf);
  const z = [0, 1, 2].map((j) => (raw[j]! - model.mean[j]!) / model.std[j]!);
  const x = [1, z[0]!, z[1]!, z[2]!, z[0]! * z[1]!];
  let logit = 0;
  for (let j = 0; j < 5; j++) logit += model.weights[j]! * x[j]!;
  return 1 / (1 + Math.exp(-logit));
}

/** The rank AUC of scored rows against a 0/1 label, average ranks for ties; 0.5 when a class is absent. */
export function aucOf(scored: { score: number; y: number }[]): number {
  const pos = scored.filter((s) => s.y === 1).length;
  const neg = scored.length - pos;
  if (pos === 0 || neg === 0) return 0.5;
  const sorted = [...scored].sort((a, b) => a.score - b.score || 0);
  const ranks = new Map<number, number>();
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1]!.score === sorted[i]!.score) j++;
    const avg = (i + j) / 2 + 1;
    for (let t = i; t <= j; t++) ranks.set(t, avg);
    i = j + 1;
  }
  let rankSum = 0;
  sorted.forEach((s, t) => {
    if (s.y === 1) rankSum += ranks.get(t)!;
  });
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

/** The propensity model's full result on one snapshot: production scores plus both validations. */
export interface PropensityResult {
  /** Whether the propensity enters the ranking under the threshold in force. */
  active: boolean;
  cvAuc: number;
  locoAuc: number;
  /** How many categories the leave-one-category-out pooling covers. */
  locoCategories: number;
  positives: number;
  weights: number[];
  score: Map<string, number>;
  /** The out-of-fold scored pairs behind cvAuc (fold order, then snapshot order): the bootstrap's input. */
  cvScored: { score: number; y: number }[];
  /** The pooled leave-one-category-out scored pairs behind locoAuc. */
  locoScored: { score: number; y: number }[];
}

/** Audit switches for the propensity model: neither changes the production defaults. */
export interface PropensityOptions {
  /** Skip the leave-one-category-out pooling (a reporting validation; it never feeds a score). */
  skipLoco?: boolean;
  /** Drop the category issuance-rate feature, scoring every row at the global rate. */
  noCategoryRate?: boolean;
}

/**
 * Train and validate the propensity model on a snapshot. Cross-validation folds are
 * assigned deterministically — positives and negatives each sorted by slug and dealt
 * round-robin into five folds — so the reported AUCs are reproducible byte for byte.
 */
export function propensityModel(
  snapshot: Snapshot,
  threshold: number = MODEL.propensity_auc_threshold,
  opts: PropensityOptions = {},
): PropensityResult {
  const rows = snapshot.protocols;
  const ages = rows.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null).sort((a, b) => a - b);
  const medianAgeDays = ages.length > 0 ? median(ages) : 0;
  const trainOpts = { noCategoryRate: opts.noCategoryRate === true };
  const production = trainPropensityOn(rows, snapshot.as_of, medianAgeDays, trainOpts);
  const score = new Map<string, number>();
  for (const p of rows) score.set(p.slug, propensityScore(production, p, snapshot.as_of));

  const bySlug = (a: SnapshotProtocol, b: SnapshotProtocol) => (a.slug < b.slug ? -1 : 1);
  const positives = rows.filter(hasIssued).sort(bySlug);
  const negatives = rows.filter((p) => !hasIssued(p)).sort(bySlug);
  const foldOf = new Map<string, number>();
  positives.forEach((p, i) => foldOf.set(p.slug, i % MODEL.propensity_folds));
  negatives.forEach((p, i) => foldOf.set(p.slug, i % MODEL.propensity_folds));
  const cvScored: { score: number; y: number }[] = [];
  for (let f = 0; f < MODEL.propensity_folds; f++) {
    const train = rows.filter((p) => foldOf.get(p.slug) !== f);
    const model = trainPropensityOn(train, snapshot.as_of, medianAgeDays, trainOpts);
    for (const p of rows) {
      if (foldOf.get(p.slug) !== f) continue;
      cvScored.push({ score: propensityScore(model, p, snapshot.as_of), y: hasIssued(p) ? 1 : 0 });
    }
  }
  const cvAuc = aucOf(cvScored);

  const categories = [...new Set(rows.map((p) => p.category).filter((c): c is string => c !== null))].sort();
  const locoScored: { score: number; y: number }[] = [];
  let locoCategories = 0;
  if (opts.skipLoco !== true) {
    for (const c of categories) {
      const held = rows.filter((p) => p.category === c);
      if (!held.some(hasIssued) || held.every(hasIssued)) continue;
      locoCategories++;
      const model = trainPropensityOn(rows.filter((p) => p.category !== c), snapshot.as_of, medianAgeDays, trainOpts);
      for (const p of held) locoScored.push({ score: propensityScore(model, p, snapshot.as_of), y: hasIssued(p) ? 1 : 0 });
    }
  }
  const locoAuc = aucOf(locoScored);

  return {
    active: cvAuc >= threshold,
    cvAuc,
    locoAuc,
    locoCategories,
    positives: positives.length,
    weights: production.weights,
    score,
    cvScored,
    locoScored,
  };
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

/** One protocol's growth, worked over by the category's own statistics. */
export interface GrowthInfo {
  /** The v2 clipped log-return, unshrunk; null when the week was not reported. */
  x: number | null;
  /** The clipped log-return after TVL-adjusted growth shrinkage; null when x is. */
  xStar: number | null;
  /** The shrinkage factor alpha in [0.5, 1]: how much of its own deviation a row keeps. */
  alpha: number;
  /** The robust z of x against the shrunk category median and MAD; null when x is. */
  z: number | null;
  /** The blended category/field percentile of xStar; null when xStar is. */
  growthPct: number | null;
  /** Growth percentile inside the category minus TVL percentile inside it, at least the gap. */
  outperformer: boolean;
}

/**
 * Every universe protocol's growth context, in one pass. The category statistics —
 * the median and MAD of the clipped log-return — are shrunk toward the global ones by
 * the multiples' own shrinkage (k = 6), a category with fewer than five reporting
 * members falls back to the global pair outright, and the MAD is floored at ln(1.15)
 * so a category whose members all sat still cannot turn a ripple into a spike. The
 * shrinkage anchor for TVL is the category's 75th-percentile TVL (the global one when
 * the category holds fewer than ten members). A protocol with no reported change, or
 * no positive TVL, keeps the floor alpha of 0.5 in its credibility story and is never
 * scored as if it were the smallest thing on the board.
 */
export function growthContext(universe: SnapshotProtocol[], alphaFloor: number = MODEL.growth_shrink_alpha_floor): Map<string, GrowthInfo> {
  const xs = new Map<string, number>();
  for (const p of universe) {
    const x = clippedLogReturn(p.change_7d);
    if (x !== null) xs.set(p.slug, x);
  }
  const globalStats = madOf([...xs.values()]);
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of universe) {
    if (p.category === null) continue;
    const list = byCategory.get(p.category) ?? [];
    list.push(p);
    byCategory.set(p.category, list);
  }
  const resolveStats = (category: string | null): { m: number; d: number } => {
    if (category !== null) {
      const members = (byCategory.get(category) ?? []).filter((p) => xs.has(p.slug));
      if (members.length >= MODEL.growth_stats_min_samples) {
        const local = madOf(members.map((p) => xs.get(p.slug)!));
        return {
          m: shrunkStat(local.med, globalStats.med, members.length),
          d: Math.max(shrunkStat(local.mad, globalStats.mad, members.length), MODEL.mad_scale_floor),
        };
      }
    }
    return { m: globalStats.med, d: Math.max(globalStats.mad, MODEL.mad_scale_floor) };
  };
  const globalTvls = universe.map((p) => p.tvl_usd).sort((a, b) => a - b);
  const globalP75 = quantile(globalTvls, 0.75);
  const p75For = (category: string | null): number => {
    if (category === null) return globalP75;
    const members = byCategory.get(category) ?? [];
    if (members.length < MODEL.growth_p75_min_samples) return globalP75;
    return quantile(members.map((p) => p.tvl_usd).sort((a, b) => a - b), 0.75);
  };
  // Ranks of a key inside the category and across the field, for the blended percentile.
  const rankAmong = (list: SnapshotProtocol[], key: (p: SnapshotProtocol) => number | null) => {
    const withKey = list.filter((p) => key(p) !== null).sort((a, b) => key(a)! - key(b)! || (a.slug < b.slug ? -1 : 1));
    const out = new Map<string, number>();
    withKey.forEach((p, i) => out.set(p.slug, withKey.length <= 1 ? 0.5 : i / (withKey.length - 1)));
    return out;
  };
  const xStarOf = new Map<string, number>();
  const alphaOf = new Map<string, number>();
  const zOf = new Map<string, number>();
  for (const p of universe) {
    const x = xs.get(p.slug);
    if (x === undefined) continue;
    const { m, d } = resolveStats(p.category);
    const p75 = p75For(p.category);
    const q = p.tvl_usd > 0 && p75 > 0 ? Math.min(1, Math.max(0, Math.log(1 + p.tvl_usd) / Math.log(1 + p75))) : 0;
    const alpha = alphaFloor + (1 - alphaFloor) * q;
    alphaOf.set(p.slug, alpha);
    xStarOf.set(p.slug, m + alpha * (x - m));
    zOf.set(p.slug, (x - m) / (1.4826 * d + 1e-9));
  }
  const globalStarRanks = rankAmong(universe, (p) => xStarOf.get(p.slug) ?? null);
  const globalTvlRanks = rankAmong(universe, (p) => p.tvl_usd);
  const categoryStarRanks = new Map<string, Map<string, number>>();
  const categoryTvlRanks = new Map<string, Map<string, number>>();
  for (const [category, members] of byCategory) {
    categoryStarRanks.set(category, rankAmong(members, (p) => xStarOf.get(p.slug) ?? null));
    categoryTvlRanks.set(category, rankAmong(members, (p) => p.tvl_usd));
  }
  const out = new Map<string, GrowthInfo>();
  for (const p of universe) {
    const x = xs.get(p.slug) ?? null;
    const xStar = xStarOf.get(p.slug) ?? null;
    let growthPct: number | null = null;
    let outperformer = false;
    if (xStar !== null) {
      const globalPct = globalStarRanks.get(p.slug)!;
      const catRanks = p.category !== null ? categoryStarRanks.get(p.category) : undefined;
      const catPct = catRanks?.get(p.slug);
      if (catPct !== undefined && p.category !== null) {
        const groupSize = (byCategory.get(p.category) ?? []).filter((q) => xStarOf.has(q.slug)).length;
        const lambda = Math.min(1, groupSize / MODEL.standing_blend_full_size);
        growthPct = lambda * catPct + (1 - lambda) * globalPct;
        const tvlCatPct = categoryTvlRanks.get(p.category)?.get(p.slug);
        if (tvlCatPct !== undefined && catPct - tvlCatPct >= MODEL.growth_outperformer_gap) outperformer = true;
      } else {
        growthPct = globalPct;
      }
    }
    out.set(p.slug, {
      x,
      xStar,
      alpha: alphaOf.get(p.slug) ?? alphaFloor,
      z: zOf.get(p.slug) ?? null,
      growthPct,
      outperformer,
    });
  }
  return out;
}

/** One protocol's chain footprint: a display percentile and the robust z of its chain count. */
export interface ChainInfo {
  /** Percentile (0-100) of the summed weights of the protocol's heaviest chains. */
  footprint: number;
  /** The robust z of ln(1 + chain count) across the whole snapshot. */
  countZ: number;
}

/**
 * Every snapshot protocol's chain footprint, display only. A chain's weight is
 * 0.5 + 0.5 x the share of the snapshot's protocols that name it, so a chain almost
 * nobody lists still counts for something and a ubiquitous one for at most 1; a
 * protocol's raw footprint is the sum over its eight heaviest chains, so a protocol
 * that lists 176 chains cannot win on stamina alone. The count z falls back to the
 * interquartile scale when the MAD collapses — over half of this snapshot lists a
 * single chain, so the MAD of ln(1 + count) is 0 and would call every second chain
 * an anomaly. None of this enters any score: with no per-chain TVL in the snapshot,
 * a footprint is coverage, not concentration.
 */
export function chainContext(snapshot: Snapshot): Map<string, ChainInfo> {
  const n = snapshot.protocols.length;
  const df = new Map<string, number>();
  for (const p of snapshot.protocols) {
    for (const chain of p.chains) {
      const key = chain.toLowerCase();
      df.set(key, (df.get(key) ?? 0) + 1);
    }
  }
  const weight = (chain: string) => 0.5 + 0.5 * ((df.get(chain.toLowerCase()) ?? 0) / Math.max(1, n));
  const raw = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const weights = p.chains.map(weight).sort((a, b) => b - a);
    raw.set(p.slug, weights.slice(0, MODEL.footprint_top_k).reduce((sum, w) => sum + w, 0));
  }
  const byRaw = [...snapshot.protocols].sort((a, b) => raw.get(a.slug)! - raw.get(b.slug)! || (a.slug < b.slug ? -1 : 1));
  const pctOf = new Map<string, number>();
  byRaw.forEach((p, i) => pctOf.set(p.slug, byRaw.length <= 1 ? 50 : Math.round((1000 * i) / (byRaw.length - 1)) / 10));
  const counts = snapshot.protocols.map((p) => Math.log(1 + p.chains.length));
  const { med, mad } = madOf(counts);
  const sortedCounts = [...counts].sort((a, b) => a - b);
  const iqr = quantile(sortedCounts, 0.75) - quantile(sortedCounts, 0.25);
  const scale = Math.max(1.4826 * mad, iqr / 1.349, 1e-9);
  const out = new Map<string, ChainInfo>();
  for (const p of snapshot.protocols) {
    out.set(p.slug, { footprint: pctOf.get(p.slug) ?? 50, countZ: (Math.log(1 + p.chains.length) - med) / scale });
  }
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
  change_7d_raw: number | null;
  change_7d_adj: number | null;
  growth_shrink_alpha: number;
  token_evidence_score: number;
  chain_footprint: number;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  token_evidence: 'confirmed' | 'likely' | 'unverified';
  age_days: number | null;
  implied_value_usd: number;
  /** The launch-propensity score (0-1): how strongly this record resembles the protocols that already issued. */
  propensity_score: number;
  /** The published ranking key: propensity x implied value when the propensity model is active, else the implied value. */
  rank_value_usd: number;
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
  change_7d_adj: number | null;
  growth_shrink_alpha: number;
  token_evidence_score: number;
  chain_footprint: number;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  propensity_score: number;
  rank_value_usd: number;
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

/** One category's observed mcap/TVL proxy with the sample it was measured from, for the dashboard's calibration panel. */
export interface CategoryProxy {
  category: string;
  multiple: number;
  samples: number;
}

/** How close the board's edge is, in rank values: its last row against the strongest eligible early-pool protocol left off it. */
export interface Cutoff {
  board_last_usd: number;
  best_excluded_usd: number | null;
  gap_usd: number | null;
}

/** The propensity model's verdict, printed on the dashboard so the ranking key is never a secret. */
export interface PropensitySummary {
  active: boolean;
  cv_auc: number;
  loco_auc: number;
  threshold: number;
  /** Bootstrap 95% intervals for the two AUCs (2,000 resamples of the scored pairs, fixed seed). */
  cv_auc_ci: [number, number];
  loco_auc_ci: [number, number];
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  calibration: Calibration;
  /** The published ranking key: propensity x implied value, or the implied value alone. */
  rank_key: 'propensity_x_implied' | 'implied';
  propensity: PropensitySummary;
  multiples: CategoryProxy[];
  universe_size: number;
  cutoff: Cutoff;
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

/** The structural half of rankability, applied to every board candidate, watchlist included. */
export function isStructurallyExcluded(p: SnapshotProtocol): boolean {
  return p.category === 'CEX' || VERSIONED_NAME.test(p.name);
}

// ---------------------------------------------------------------------------
// Pool hygiene: three written rules, applied to every board candidate before
// seats are filled, with every removal listed in docs/pool-hygiene.md.
//
//   structural    a candidate the structural rule excludes (an exchange, or a
//                 versioned pool of another protocol) never takes a seat — the
//                 same test the early pool already used, now applied to the
//                 watchlist seats as well so the rule has no side door.
//   family-issued a candidate whose brand family already has a token in this
//                 snapshot (a sibling entry records a positive market cap) is
//                 not a pre-token protocol in any useful sense: the brand has
//                 issued, whatever this sub-entry's own fields say.
//   family-seat   one seat per brand family: when two candidates share a brand
//                 head, only the higher rank value keeps the seat.
//
// A brand family is read off the slug alone: the first token of the slug after
// version tokens (v2, 3, 1.5, ...) are dropped. A short list of generic English
// heads that are words, not brands ('project' — Project 0 and Project X are
// different houses — and 'the'), forms no family. The rule is crude by design — it has no
// fitted parameters — and the generated hygiene document lists every family it
// found, so a reader can audit each merge by eye.
// ---------------------------------------------------------------------------

const GENERIC_HEADS = new Set(['project', 'the']);
const VERSION_TOKEN = /^v?\d+(\.\d+)?$/;

/** A slug's brand head: its first token once version tokens are dropped; null when the head is a generic word. */
export function brandHead(slug: string): string | null {
  const tokens = slug
    .toLowerCase()
    .split('-')
    .filter((t) => t !== '' && !VERSION_TOKEN.test(t));
  if (tokens.length === 0) return null;
  const head = tokens[0]!;
  return GENERIC_HEADS.has(head) ? null : head;
}

/** Every brand family in the snapshot with two or more members, keyed by brand head. */
export function brandFamilies(snapshot: Snapshot): Map<string, SnapshotProtocol[]> {
  const out = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const head = brandHead(p.slug);
    if (head === null) continue;
    const list = out.get(head) ?? [];
    list.push(p);
    out.set(head, list);
  }
  for (const [head, list] of out) if (list.length < 2) out.delete(head);
  return out;
}

/** One hygiene removal: who lost the seat, under which rule, and the family behind it. */
export interface HygieneRemoval {
  slug: string;
  name: string;
  rule: 'structural' | 'family-issued' | 'family-seat';
  family: string | null;
  detail: string;
}

/**
 * Apply the hygiene rules to scored candidates (each carrying its rank value) and
 * split them into the eligible and the removed, every removal explained. The rules
 * run in the order above: structural first, then family-issued, then one seat per
 * family among what survives.
 */
export function applyHygiene<T extends { p: SnapshotProtocol; rankValue: number }>(
  snapshot: Snapshot,
  candidates: T[],
): { kept: T[]; removed: HygieneRemoval[] } {
  const removed: HygieneRemoval[] = [];
  const families = brandFamilies(snapshot);
  const issuedHeads = new Set<string>();
  for (const [head, members] of families) {
    if (members.some(hasIssued)) issuedHeads.add(head);
  }
  const afterStructural: T[] = [];
  for (const c of candidates) {
    if (isStructurallyExcluded(c.p)) {
      removed.push({
        slug: c.p.slug,
        name: c.p.name,
        rule: 'structural',
        family: brandHead(c.p.slug),
        detail: c.p.category === 'CEX' ? 'category is CEX' : 'name carries a version suffix',
      });
    } else afterStructural.push(c);
  }
  const afterIssued: T[] = [];
  for (const c of afterStructural) {
    const head = brandHead(c.p.slug);
    if (head !== null && issuedHeads.has(head)) {
      const sibling = families.get(head)!.find(hasIssued)!;
      removed.push({
        slug: c.p.slug,
        name: c.p.name,
        rule: 'family-issued',
        family: head,
        detail: `sibling ${sibling.slug} already records a market cap`,
      });
    } else afterIssued.push(c);
  }
  const byHead = new Map<string, T[]>();
  const kept: T[] = [];
  for (const c of afterIssued) {
    const head = brandHead(c.p.slug);
    if (head === null) {
      kept.push(c);
      continue;
    }
    const list = byHead.get(head) ?? [];
    list.push(c);
    byHead.set(head, list);
  }
  for (const [head, list] of byHead) {
    const sorted = [...list].sort((a, b) => b.rankValue - a.rankValue || (a.p.slug < b.p.slug ? -1 : 1));
    kept.push(sorted[0]!);
    for (const c of sorted.slice(1)) {
      removed.push({
        slug: c.p.slug,
        name: c.p.name,
        rule: 'family-seat',
        family: head,
        detail: `seat kept by ${sorted[0]!.p.slug} (rank value ${sorted[0]!.rankValue} over ${c.rankValue})`,
      });
    }
  }
  removed.sort((a, b) => (a.slug < b.slug ? -1 : 1));
  return { kept, removed };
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

/**
 * The signal tags one protocol's record earns, in a fixed order so output is stable.
 * The spike family is read off the robust z of the week's clipped log-return against
 * the protocol's own category (the same shrunk median and floored MAD the growth
 * shrinkage uses), with an absolute semantic floor so the words never lie: a move is
 * a 'category-spike' only when it is both large (+50% or more) and extreme for its
 * category (z at least 3.5); a large move its category shares is an 'absolute-surge';
 * a category-relative outlier under +50% is a 'relative-outperformer', never a spike.
 * The downside is symmetric: 'category-crash' needs both -30% or worse and z at most
 * -3.5, else the plain 'sharp-drop' stands. The old one-size 'spike-up' tag is gone:
 * the two surge tags replace it, and the dashboard's tag filter is built from the
 * tags rows actually carry, so no stale option survives.
 */
export function tagsFor(
  p: SnapshotProtocol,
  age: number | null,
  standing: { pct: number; scope: StandingScope },
  growth: { z: number | null; outperformer: boolean },
  chain: { countZ: number },
  thresholds: { spikeZ?: number; outperformerZ?: number; crashZ?: number } = {},
): string[] {
  const spikeZ = thresholds.spikeZ ?? MODEL.spike_z;
  const outperformerZ = thresholds.outperformerZ ?? MODEL.outperformer_z;
  const crashZ = thresholds.crashZ ?? MODEL.crash_z;
  const tags: string[] = [];
  const change = p.change_7d;
  const z = growth.z;
  if (change !== null && change >= 50) {
    tags.push(z !== null && z >= spikeZ ? 'category-spike' : 'absolute-surge');
  } else if (change !== null && z !== null && z >= outperformerZ) {
    tags.push('relative-outperformer');
  }
  if (change !== null && change <= -30) {
    tags.push(z !== null && z <= -crashZ ? 'category-crash' : 'sharp-drop');
  }
  if (change !== null && change >= 2 && change <= 25) tags.push('steady-growth');
  if (growth.outperformer) tags.push('growth-outperformer');
  if (change === null) tags.push('no-momentum-data');
  if (age !== null && age < 180) tags.push('young');
  if (age !== null && age >= 365 && age <= 1460) tags.push('golden-window');
  if (age !== null && age > 1460) tags.push('veteran');
  if (age !== null && age > 2190 && change !== null && Math.abs(change) < 2) tags.push('stale');
  if (age === null) tags.push('age-unknown');
  if (p.chains.length === 1) tags.push('single-chain');
  if (p.chains.length >= 5) tags.push('multi-chain');
  if (p.chains.length > 20) tags.push('broad-chain-coverage');
  if (chain.countZ >= MODEL.spike_z) tags.push('extreme-chain-footprint');
  if (standing.scope !== 'global' && standing.pct >= 0.9) tags.push('category-leader');
  if (p.category === null) tags.push('uncategorised');
  return tags;
}

/** The risk level the tags add up to: any hot flag makes the row high, a calm golden record low. */
export function riskFor(tags: string[]): 'high' | 'medium' | 'low' {
  if (
    tags.includes('category-spike') ||
    tags.includes('absolute-surge') ||
    tags.includes('category-crash') ||
    tags.includes('sharp-drop') ||
    tags.includes('young')
  )
    return 'high';
  if (tags.includes('golden-window') && (tags.includes('steady-growth') || tags.includes('category-leader'))) return 'low';
  return 'medium';
}

/** The context one protocol is scored in: its standing, its growth rank, its watchlist seat. */
export interface ScoreContext {
  standing: { pct: number; scope: StandingScope };
  growthPct: number | null;
  onWatchlist: boolean;
  /** The growth week's worked form: the shrunk return the multiplier is taken on, its robust z, its flags. */
  growth: GrowthInfo;
  /** The chain footprint context: the robust z of the row's chain count. */
  chain: ChainInfo;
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
  const growthMult = 1 + MODEL.growth_weight * (ctx.growth.xStar ?? 0);
  const age = ageDays(asOf, p.listed_at);
  const maturityMult = maturityFor(age);
  const extraChains = Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_extra_chains);
  const breadthMult = 1 + extraChains * MODEL.breadth_per_extra_chain;
  const standingMult = MODEL.standing_base + MODEL.standing_range * ctx.standing.pct;
  const sq = credibilityFor(p, asOf, age, ctx.onWatchlist);
  const credibilityMult = MODEL.credibility_floor + (MODEL.credibility_range * sq) / 100;
  const tags = tagsFor(p, age, ctx.standing, ctx.growth, ctx.chain);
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
  const volatile =
    tags.includes('category-spike') || tags.includes('category-crash')
      ? ' Its week was extreme even for its own category — expect sharp volatility and do not size up on the strength of one week.'
      : '';
  if (risk === 'high') {
    return `This row carries the flags ${named}: treat it as a speculative ticket — test size only, and re-check the position every week.${volatile}`;
  }
  if (risk === 'low') {
    return `This row carries the flags ${named}: the steadier end of this board, but re-check the position weekly all the same.`;
  }
  return `This row carries the flags ${named}: keep the position modest and re-check it every week.${volatile}`;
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

/** The ranked board and everything it was scored with, in one pass. */
export interface BuildOptions {
  multiples?: MultipleOptions;
  /** The CV-AUC bar the propensity must clear to enter the ranking; the audit turns it. */
  propensityThreshold?: number;
  /** Audit switches for the propensity model (defaults are the production form). */
  propensityOpts?: PropensityOptions;
  /** Which valuation the board is scored with: the registered adoption rule, or a forced form for audits. */
  valuation?: 'auto' | 'constant' | 'size';
  /** Bootstrap resamples for the size-conditional fit (audits may lower it; production uses the model constant). */
  valuationBootstrapReps?: number;
  /** Skip the adoption comparison (the backtest uses the form the real snapshot already decided). */
  valuationSkipOof?: boolean;
}

interface ScoredBoard {
  board: BoardRow[];
  table: MultipleTable;
  cutoff: Cutoff;
  propensity: PropensityResult;
  hygiene: HygieneRemoval[];
}

/** One scored candidate: the protocol, its scoring context, its valuation working and its rank value. */
export interface ScoredCandidate {
  p: SnapshotProtocol;
  standing: { pct: number; scope: StandingScope };
  growth: GrowthInfo;
  chain: ChainInfo;
  v: ReturnType<typeof scoreProtocol>;
  prop: number;
  rankValue: number;
}

/** Every candidate scored, split by hygiene: the shared core the board and the audit tools rank from. */
export interface CandidateScoring {
  table: MultipleTable;
  propensity: PropensityResult;
  scored: ScoredCandidate[];
  kept: ScoredCandidate[];
  removed: HygieneRemoval[];
  isEarly: Set<string>;
}

/**
 * Score every board candidate and apply hygiene. This is the production pipeline up
 * to the seat-filling: the board builder seats from it, and the diagnostics and
 * backtest tools rank the same kept candidates under variant keys, so a tool can
 * never drift from the program it audits.
 */
export function scoreCandidates(snapshot: Snapshot, opts: BuildOptions = {}): CandidateScoring {
  const valuation = opts.valuation ?? 'auto';
  const table =
    valuation === 'constant'
      ? measureMultiples(snapshot, opts.multiples)
      : measureValuation(snapshot, opts.multiples, valuation, {
          bootstrapReps: opts.valuationBootstrapReps,
          skipOof: opts.valuationSkipOof,
        });
  const propensity = propensityModel(snapshot, opts.propensityThreshold, opts.propensityOpts);
  const universe = snapshot.protocols.filter(isRankable);
  const standings = categoryPercentiles(universe);
  const growthCtx = growthContext(universe);
  const chainCtx = chainContext(snapshot);
  const watchSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

  // The candidate pool, stated in full — this is the board's eligibility rule, and
  // the README prints it in one sentence: every watchlist protocol, plus every
  // rankable protocol below the watchlist floor. Version 3 admitted the early pool
  // by raw TVL and ranked it by implied value, two different keys, which is exactly
  // how its cutoff came out inverted; version 4 scores every candidate and fills
  // the early seats by the same rank value that orders the board.
  const candidates: SnapshotProtocol[] = [];
  const isEarly = new Set<string>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) candidates.push(p);
  }
  for (const p of snapshot.protocols) {
    if (watchSet.has(p.slug) || !isRankable(p) || p.tvl_usd >= snapshot.floor_usd) continue;
    candidates.push(p);
    isEarly.add(p.slug);
  }

  const ctxFor = (p: SnapshotProtocol): ScoreContext => {
    const standing = standings.get(p.slug) ?? { pct: 0.5, scope: 'global' as const };
    const raw = clippedLogReturn(p.change_7d);
    const growth: GrowthInfo = growthCtx.get(p.slug) ?? {
      x: raw,
      xStar: raw,
      alpha: MODEL.growth_shrink_alpha_floor,
      z: null,
      growthPct: null,
      outperformer: false,
    };
    const chain: ChainInfo = chainCtx.get(p.slug) ?? { footprint: 50, countZ: 0 };
    return { standing, growthPct: growth.growthPct, onWatchlist: watchSet.has(p.slug), growth, chain };
  };

  const scoredAll = candidates.map((p) => {
    const ctx = ctxFor(p);
    const v = scoreProtocol(p, snapshot.as_of, table, ctx);
    const prop = propensity.score.get(p.slug) ?? 0;
    const rankValue = propensity.active ? Math.max(1, Math.round(prop * v.implied)) : v.implied;
    return { p, standing: ctx.standing, growth: ctx.growth, chain: ctx.chain, v, prop, rankValue };
  });
  const { kept, removed } = applyHygiene(snapshot, scoredAll);
  return { table, propensity, scored: scoredAll, kept, removed, isEarly };
}

function buildBoardScored(snapshot: Snapshot, opts: BuildOptions = {}): ScoredBoard {
  const { table, propensity, kept, removed, isEarly } = scoreCandidates(snapshot, opts);
  const byRankValue = (a: { rankValue: number; p: SnapshotProtocol }, b: { rankValue: number; p: SnapshotProtocol }) =>
    b.rankValue - a.rankValue || (a.p.slug < b.p.slug ? -1 : 1);
  const keptWatch = kept.filter((c) => !isEarly.has(c.p.slug));
  const keptEarly = kept.filter((c) => isEarly.has(c.p.slug)).sort(byRankValue);
  const seatedEarly = keptEarly.slice(0, EARLY_ROWS);
  const seated = [...keptWatch, ...seatedEarly].sort(byRankValue);

  const adjPct = (xStar: number | null): number | null =>
    xStar === null ? null : Math.round((Math.pow(2, xStar) - 1) * 10000) / 100;
  const board = seated.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    change_7d_raw: s.p.change_7d,
    change_7d_adj: adjPct(s.growth.xStar),
    growth_shrink_alpha: round4(s.growth.alpha),
    token_evidence_score: evidenceScore(s.p),
    chain_footprint: s.chain.footprint,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    token_evidence: s.v.evidence,
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    propensity_score: round4(s.prop),
    rank_value_usd: s.rankValue,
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
  // The board's edge, in rank values: its last row against the strongest eligible
  // early-pool protocol that competed for the same seats and missed. Eligibility
  // is the rule above and the seats are filled by this same key, so the gap cannot
  // invert the way version 3's did; hygiene removals are disqualifications, listed
  // in docs/pool-hygiene.md, and never enter this comparison.
  const excludedEarly = keptEarly.slice(seatedEarly.length);
  const bestExcluded = excludedEarly.length > 0 ? Math.max(...excludedEarly.map((c) => c.rankValue)) : null;
  const last = board.length > 0 ? board[board.length - 1]!.rank_value_usd : 0;
  const cutoff: Cutoff = {
    board_last_usd: last,
    best_excluded_usd: bestExcluded,
    gap_usd: bestExcluded === null ? null : last - bestExcluded,
  };
  return { board, table, cutoff, propensity, hygiene: removed };
}

/** The ranked board: every watchlist protocol, then the early rows below the floor, best rank value first. */
export function buildBoard(snapshot: Snapshot, opts: BuildOptions = {}): BoardRow[] {
  return buildBoardScored(snapshot, opts).board;
}

/** The full scored build — board, cutoff, propensity verdict and hygiene removals — for the audit tooling. */
export function auditBuild(snapshot: Snapshot, opts: BuildOptions = {}): ScoredBoard {
  return buildBoardScored(snapshot, opts);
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
export function buildRadar(snapshot: Snapshot, opts: BuildOptions = {}): { board: BoardRow[]; radar: RadarData } {
  const { board, table, cutoff, propensity } = buildBoardScored(snapshot, opts);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    calibration: table.calibration,
    rank_key: propensity.active ? 'propensity_x_implied' : 'implied',
    propensity: {
      active: propensity.active,
      cv_auc: round4(propensity.cvAuc),
      loco_auc: round4(propensity.locoAuc),
      threshold: opts.propensityThreshold ?? MODEL.propensity_auc_threshold,
      cv_auc_ci: (() => {
        const ci = bootstrapAucCi(propensity.cvScored);
        return [round4(ci.lo), round4(ci.hi)] as [number, number];
      })(),
      loco_auc_ci: (() => {
        const ci = bootstrapAucCi(propensity.locoScored);
        return [round4(ci.lo), round4(ci.hi)] as [number, number];
      })(),
    },
    multiples: [...table.byCategory.entries()]
      .map(([category, v]) => ({ category, multiple: round4(v.multiple), samples: v.samples }))
      .sort((a, b) => (a.category < b.category ? -1 : 1)),
    universe_size: snapshot.protocols.length,
    cutoff,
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
      change_7d_adj: r.change_7d_adj,
      growth_shrink_alpha: r.growth_shrink_alpha,
      token_evidence_score: r.token_evidence_score,
      chain_footprint: r.chain_footprint,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      propensity_score: r.propensity_score,
      rank_value_usd: r.rank_value_usd,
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
    if (board[i]!.rank_value_usd > board[i - 1]!.rank_value_usd) return `row ${i + 1} outranks row ${i} on the rank value`;
  }
  if (board.length >= 2 && board[0]!.rank_value_usd === board[board.length - 1]!.rank_value_usd) {
    return 'every row carries the same rank value: the board ranks nothing';
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!Number.isSafeInteger(r.rank_value_usd) || r.rank_value_usd <= 0) return `${r.slug} has rank value ${r.rank_value_usd}`;
    if (r.token_evidence_score >= 0.6) return `${r.slug} records a market cap: it is not a pre-token row`;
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
      chains: Array.isArray(p.chains) ? normalizeChains(p.chains.filter((c): c is string => typeof c === 'string')) : [],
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
