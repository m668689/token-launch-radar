# Appendix — the round-3 review response: sharper backtest metrics, and the age ablation

This appendix answers a third review round on version 4.1. It changes no score and no ranking: the production program, its model and its board are untouched, and everything here is offline recomputation from the sealed snapshot. Two things are done: the hidden-label backtest of [`docs/backtest.md`](backtest.md) is re-expressed in metrics that carry their own random baselines, and the propensity is refit without its age term to measure what that term is carrying.

## The backtest, re-measured

The recomputation first replicated `tools/backtest.ts` exactly — same seed (mulberry32, 20261201), same 24 repeats, same 15-of-74 disguises per repeat, same retraining, same rankings — and reproduced the published table to the digit (production median percentile 0.425, recall@200 0.958; pure TVL 0.690 / 0.839; the constant-multiple key 0.663 / 0.869; hygiene removals 0.5 per repeat) before any new number was computed from it.

**The pool, stated.** Each repeat ranks the disguised protocols among **223–224** post-hygiene candidates (mean 223.9). That pool size fixes the random-ordering baselines the original table lacked: a random ranking scores recall@200 = 200 / 223.9 = **0.893**, recall@50 = **0.223**, AUC **0.500**, and a median percentile of **0.500**. Recall@200 over a pool of 224 is a lenient test, and the original verdict should be read against 0.893, not against 0.

**Percentile direction, defined.** A disguised protocol's percentile is its rank divided by the pool size, rank 1 at the top — so **smaller is better**: 0.425 means the median disguised protocol sits 42.5% of the way down the pool (about rank 95 of 224). All keys are now reported, not only the production key.

**AUC, defined.** Within each repeat's ranked pool, the key's values are scored as a rank AUC of the disguised protocols against the genuinely unissued candidates (average ranks for ties). A disguised protocol that hygiene removed anyway (0.5 per repeat on average) is outside the pool and outside the AUC; in the recalls it counts as not recalled, as in the original protocol.

| key | AUC vs genuinely unissued (mean) | 95% band | recall@50 (mean) | recall@200 (mean) | median percentile (mean) |
| --- | --- | --- | --- | --- | --- |
| production (v4.1) | **0.569** | [0.441, 0.640] | 0.194 | 0.958 | 0.425 |
| propensity × constant (v4 key) | 0.529 | [0.401, 0.603] | 0.161 | 0.958 | 0.475 |
| constant multiple (v3 key) | 0.378 | [0.261, 0.487] | 0.083 | 0.869 | 0.663 |
| pure TVL | 0.350 | [0.235, 0.465] | 0.031 | 0.839 | 0.690 |
| random ordering | 0.500 | — | 0.223 | 0.893 | 0.500 |

Read plainly:

- Pure TVL is worse than random *inside this pool* — recall@200 of 0.839 against a random 0.893, and an AUC of 0.350, below the 0.5 of a coin flip. The candidate pool is pre-filtered (a $50M eligibility floor, the watchlist seated by construction), and inside it the genuinely unissued include the field's largest names while the issuers who could be disguised skew smaller, so size alone points the wrong way. The constant-multiple (v3) key inherits most of that: AUC 0.378.
- The production key is the only key clearly on the right side of random by AUC (0.569), and its edge is in the broad middle — it keeps disguised issuers out of the pool's bottom half (median percentile 0.425 against TVL's 0.690) — not at the very top: its recall@50 of 0.194 sits at, not above, the random 0.223 (bands overlap), because the pool's top is held by genuinely unissued, high-propensity large names. Nothing in the original document measured the top; now it is measured, and it is not a strength.
- None of this rescues a claim the registered verdict withheld: **the backtest shows no significant advantage over pure TVL** on the registered recall@200 comparison, bands overlapping. What the sharper metrics change is the shape of that sentence — the production key is a weak positive signal where TVL is a negative one inside this pool — not its registered truth value.

## The age ablation

The propensity's standardised age coefficient is +0.576 — positive, under a cumulative-incidence warning the README prints. The diagnostics' variance decomposition makes the propensity the ranking's largest single term (51.8% of log-rank variance), and inside the propensity the age and category-rate terms outweigh its own log-TVL term (+0.057) by an order of magnitude. So: what is the age term carrying?

**Method.** The propensity was refit with the age feature removed — features cut from [log TVL, log record age, category issuance rate] to [log TVL, category issuance rate], the size × age interaction going with it — with everything else held to the production implementation item for item: the same k = 6 shrunk category issuance rate, fold-internal standardisation, the same fixed-iteration gradient descent, and the same slug-dealt stratified 5-fold protocol for its cross-validated AUC. Hygiene, the valuation, the seat split and the production board were not touched; the ablation board is built by substituting the refit's scores into the same rank value and re-running the same hygiene and seating.

| | production propensity | without the age term |
| --- | --- | --- |
| CV AUC | 0.633 | **0.565** |
| standardised weights | intercept −1.884, log TVL +0.057, log age **+0.576**, category rate +0.784, size × age −0.151 | intercept −1.769, log TVL +0.009, category rate +0.752 |
| clears the registered 0.60 bar | yes | **no** |

Two readings, both reported:

- **Under the registered rule.** At 0.565 the no-age model would never have entered the ranking — the bar it failed is the bar the production model was held to. The board that results is the implied-value board (the propensity switched off): Spearman **0.680** against production, board Jaccard 0.923, top-10 overlap **6 of 10** — identical to the "propensity removed" row of [`docs/diagnostics.md`](diagnostics.md), which is the same board reached from the other direction. The age term is therefore not a garnish on the propensity: it is the term that carries the model over its own gate. Remove it and there is no propensity in the key at all.
- **With the gate waived** (the no-age scores forced into the key, purely to isolate the term's marginal effect on the ordering): Spearman **0.891** against production, board Jaccard 0.961, top-10 overlap **9 of 10**. The age term's direct grip on the ordering — especially at the top — is modest; its decisive effect is on the model's measured discrimination, not on which names head the board.

The tension a reviewer would name is real, and sharper after this measurement: a term whose direction the entry itself warns may be backwards (cumulative incidence, not imminence) is the term the ranking's largest component depends on to exist. The production board is unchanged by this appendix; the numbers are published so the dependence is a measured fact a reader can weigh, not a caveat in prose.

## What this appendix does not do

It does not re-tune anything. The no-age model is not a candidate replacement (it fails the registered bar), the backtest metrics are a re-expression of the registered test rather than a new test chosen after the fact, and no production file — model, entrypoint or tool — was modified to produce any number here.
