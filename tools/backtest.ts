// The version 4.1 hidden-label backtest (README Rule D): disguise a random fifth
// of the issuers the pipeline could ever rank as unissued, retrain the whole
// production pipeline on what remains, and ask where the disguised protocols
// land. Offline, seeded, deterministic — the same discipline as the model.
//
//   node tools/backtest.ts --input <snapshot.json>
//
// Writes docs/backtest.md. Four keys are compared on identical footing, as pure
// rankings over the production run's post-hygiene candidate pool: the
// production key, pure TVL, the constant-multiple key (implied value alone),
// and propensity x constant multiple (the v4 key).

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hasIssued,
  isStructurallyExcluded,
  measureValuation,
  mulberry32,
  parseSnapshot,
  scoreCandidates,
  type Snapshot,
  type SnapshotProtocol,
} from '../lib/model.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = join(here, '..');
const inputArg = process.argv[process.argv.indexOf('--input') + 1];
if (!inputArg) throw new Error('pass --input <snapshot.json>');
const snapshot: Snapshot = parseSnapshot(readFileSync(inputArg, 'utf8'));

const REPEATS = 24;
const SEED = 20261201;
const HIDE_FRACTION = 0.2;

// The production valuation form is the one the real snapshot's registered rule
// admitted; the backtest retrains that form per repeat, it does not re-litigate it.
const productionTable = measureValuation(snapshot);
const productionValuation: 'size' | 'constant' =
  productionTable.size !== undefined && productionTable.size.adopted ? 'size' : 'constant';

// Only an issuer the pipeline could ever rank can test the ranking: above the
// watchlist floor and off the watchlist, a disguised issuer is not a candidate
// under any key (the floor is an eligibility rule, identical for every key), so
// the hide pool is the issuers that would be candidates if disguised.
const watchSet = new Set(snapshot.watchlist);
const hidePool = snapshot.protocols.filter(
  (p) => hasIssued(p) && !isStructurallyExcluded(p) && !watchSet.has(p.slug) && p.tvl_usd < snapshot.floor_usd,
);
const hideCount = Math.round(HIDE_FRACTION * hidePool.length);

interface KeyResult {
  medianPercentile: number;
  recallAt200: number;
  hygieneDropped: number;
}
const KEYS = ['production', 'pure TVL', 'constant multiple (v3 key)', 'propensity x constant (v4 key)'] as const;
type KeyName = (typeof KEYS)[number];
const perRepeat = new Map<KeyName, KeyResult[]>(KEYS.map((k) => [k, []]));

const rand = mulberry32(SEED);
for (let rep = 0; rep < REPEATS; rep++) {
  const shuffled = [...hidePool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const hidden = new Set(shuffled.slice(0, hideCount).map((p) => p.slug));
  const modified: Snapshot = {
    ...snapshot,
    protocols: snapshot.protocols.map((p) =>
      hidden.has(p.slug) ? { ...p, mcap_usd: null, gecko_id: null, symbol: null } : p,
    ),
  };
  const auditOpts = { valuationSkipOof: true, valuationBootstrapReps: 500, propensityOpts: { skipLoco: true } } as const;
  const production = scoreCandidates(modified, { valuation: productionValuation, ...auditOpts });
  const v4 = scoreCandidates(modified, { valuation: 'constant', ...auditOpts });
  const v3 = scoreCandidates(modified, { valuation: 'constant', propensityThreshold: 2, ...auditOpts });
  const keptSlugs = production.kept.map((c) => c.p.slug);
  const rankValueOf = (scored: { p: SnapshotProtocol; rankValue: number }[]) =>
    new Map(scored.map((c) => [c.p.slug, c.rankValue]));
  const keyValues: Record<KeyName, Map<string, number>> = {
    production: rankValueOf(production.scored),
    'pure TVL': new Map(production.scored.map((c) => [c.p.slug, c.p.tvl_usd])),
    'constant multiple (v3 key)': rankValueOf(v3.scored),
    'propensity x constant (v4 key)': rankValueOf(v4.scored),
  };
  for (const key of KEYS) {
    const values = keyValues[key];
    const ranked = [...keptSlugs].sort((a, b) => (values.get(b) ?? 0) - (values.get(a) ?? 0) || (a < b ? -1 : 1));
    const rankOf = new Map(ranked.map((slug, i) => [slug, i + 1]));
    const percentiles: number[] = [];
    let recalled = 0;
    let dropped = 0;
    for (const slug of hidden) {
      const rank = rankOf.get(slug);
      if (rank === undefined) {
        percentiles.push(1);
        dropped++;
      } else {
        percentiles.push(rank / ranked.length);
        if (rank <= 200) recalled++;
      }
    }
    percentiles.sort((a, b) => a - b);
    const mid = Math.floor(percentiles.length / 2);
    const medianPercentile =
      percentiles.length % 2 === 1 ? percentiles[mid]! : (percentiles[mid - 1]! + percentiles[mid]!) / 2;
    perRepeat.get(key)!.push({ medianPercentile, recallAt200: recalled / hideCount, hygieneDropped: dropped });
  }
  process.stdout.write(`backtest: repeat ${rep + 1}/${REPEATS} done\n`);
}

function band(values: number[]): { mean: number; lo: number; hi: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const q = (f: number) => {
    const pos = (sorted.length - 1) * f;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base + 1] === undefined ? sorted[base]! : sorted[base]! + rest * (sorted[base + 1]! - sorted[base]!);
  };
  return { mean, lo: q(0.025), hi: q(0.975) };
}

const summary = new Map<KeyName, { pct: ReturnType<typeof band>; rec: ReturnType<typeof band>; dropped: number }>();
for (const key of KEYS) {
  const results = perRepeat.get(key)!;
  summary.set(key, {
    pct: band(results.map((r) => r.medianPercentile)),
    rec: band(results.map((r) => r.recallAt200)),
    dropped: results.reduce((a, r) => a + r.hygieneDropped, 0) / results.length,
  });
}

const prod = summary.get('production')!;
const tvl = summary.get('pure TVL')!;
const beatsTvl = prod.rec.mean > tvl.rec.mean && prod.rec.lo > tvl.hi;

const lines: string[] = [];
lines.push('# Backtest — the hidden-label end-to-end test');
lines.push('');
lines.push(`Generated by \`tools/backtest.ts\` from the sealed snapshot (as of ${snapshot.as_of}). ${REPEATS} repeats, mulberry32 seed ${SEED}: the document reproduces exactly.`);
lines.push('');
lines.push('## Protocol');
lines.push('');
lines.push(`Of the ${snapshot.protocols.filter(hasIssued).length} protocols that record a market cap, ${hidePool.length} could ever be ranked by this pipeline if unissued (below the $${(snapshot.floor_usd / 1e6).toFixed(0)}M watchlist floor, not on the watchlist, not structurally excluded — the floor is an eligibility rule and binds every key identically, so issuers above it test the floor, not the ranking). Each repeat disguises ${hideCount} of them (20%) as unissued — all three token fields cleared, exactly as genuine pre-token rows appear in this snapshot — retrains the whole production pipeline in its final version 4.1 form (hygiene, propensity with its cross-validated activation, the ${productionValuation === 'size' ? 'size-conditional' : 'constant'} valuation the real snapshot's rule admitted) on the remaining data, and ranks the disguised protocols among the genuinely unissued candidates that survive hygiene. The four keys are compared as pure rankings over that same post-hygiene pool; the board's seat split is a display rule, not part of any key. A disguised protocol that hygiene removes anyway (a family seat taken by a sibling, most often) is scored at the worst percentile and never recalled, and the average number removed per repeat is reported.`);
lines.push('');
lines.push('## Results');
lines.push('');
lines.push('| key | median rank percentile of the disguised (mean over repeats) | 95% band | recall@200 (mean) | 95% band | hygiene-removed per repeat |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const key of KEYS) {
  const s = summary.get(key)!;
  lines.push(
    `| ${key} | ${s.pct.mean.toFixed(3)} | [${s.pct.lo.toFixed(3)}, ${s.pct.hi.toFixed(3)}] | ${s.rec.mean.toFixed(3)} | [${s.rec.lo.toFixed(3)}, ${s.rec.hi.toFixed(3)}] | ${s.dropped.toFixed(1)} |`,
  );
}
lines.push('');
if (beatsTvl) {
  lines.push(`**Verdict.** The production key's recall@200 (mean ${prod.rec.mean.toFixed(3)}, band [${prod.rec.lo.toFixed(3)}, ${prod.rec.hi.toFixed(3)}]) beats pure TVL (mean ${tvl.rec.mean.toFixed(3)}, band [${tvl.rec.lo.toFixed(3)}, ${tvl.rec.hi.toFixed(3)}]) with the bands clear of each other: on this snapshot's own evidence, the pipeline finds disguised issuers better than size alone does.`);
} else {
  lines.push(`**Verdict, as registered.** The backtest shows no significant advantage over pure TVL: the production key's recall@200 (mean ${prod.rec.mean.toFixed(3)}, band [${prod.rec.lo.toFixed(3)}, ${prod.rec.hi.toFixed(3)}]) does not beat pure TVL (mean ${tvl.rec.mean.toFixed(3)}, band [${tvl.rec.lo.toFixed(3)}, ${tvl.rec.hi.toFixed(3)}]) with clear bands. The ranking machinery is, by this test, not demonstrably better than ordering by size at finding protocols that look like issuers — printed because Rule D registered the sentence in advance, not because it is comfortable.`);
}
lines.push('');
lines.push('## What this test cannot say');
lines.push('');
lines.push('The disguised protocols are protocols that *did* issue; the test validates resemblance to the already-issued, not future issuance. It remains a positive-unlabelled problem: some genuinely unissued candidates ranked above a disguised issuer will issue after the snapshot and are counted here as obstacles. No accuracy promise is made from these numbers, for any key.');
lines.push('');
writeFileSync(join(repoRoot, 'docs', 'backtest.md'), lines.join('\n'));
process.stdout.write('backtest: wrote docs/backtest.md\n');
