# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/m668689/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/m668689/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot of the protocol universe and ranks every protocol that records no token yet by a **rank value — launch propensity × implied value**. The propensity says how strongly a protocol's record resembles the protocols in this snapshot that already issued, from a five-parameter logistic model that had to clear a pre-registered out-of-sample bar before it was allowed into the ranking (below). The implied value says what its token would be worth if it issued at the proxy its category actually carries: TVL × an observed mcap/TVL proxy **measured from the snapshot's own trading protocols** (the median market cap ÷ TVL per category, shrunk toward the global median **in log space** when a sample is thin), adjusted for 7-day growth as a clipped log return after TVL-adjusted growth shrinkage toward the category median, a segmented maturity utility over the record's length, chain breadth, the protocol's TVL percentile blended between its category and the whole field, and a credibility discount for how well the snapshot describes the row. That proxy is an observed relationship among protocols that already issued; it is not a prediction of what an unissued protocol's market cap will be, and the propensity is a resemblance score, not a probability that a token will come. The candidate pool is cleaned before it is ranked — a protocol whose brand already has a token in this snapshot is removed, and each brand family keeps one seat. It hands back a ranked board of 200 protocols — each with its signal tags (spikes and crashes judged against the protocol's own category by a robust z-score, not by one absolute threshold), a risk level, a five-dimension radar score (size 30 · growth 30 · maturity 15 · breadth 10 · credibility 15, missing inputs shrunk toward neutral rather than scored zero — a diagnostic portrait that does not enter the ranking), a token-evidence tier (confirmed, likely or unverified — "no token recorded" is not "confirmed unlaunched"; evidence is a pool filter, no longer a displayed score), the model's full per-factor working including the propensity step, and a farm plan sized and worded from those tags — plus a static dashboard with category, risk and signal filters, an opportunity matrix, a display-only chain footprint column (a weighted footprint from chain-name coverage only, never scored), CSV/JSON export of the current view and nine sort orders to read it in. Both values are heuristics, not market valuations.

## Eligibility, in one sentence

The board seats every watchlist protocol plus the highest rank values among the eligible early protocols below the watchlist floor, after pool hygiene — so the seats are filled by the same key that ranks them, and the board's edge cannot invert.

That sentence is load-bearing. The previous version admitted the early seats **by TVL** and then ranked the board **by implied value**; the two keys disagreed at the edge, and its own footer reported a cutoff gap of −$3,796,838 — the strongest protocol left off the board implied $3.8M more than the board's last row. One key now does both jobs. On this snapshot the board's last row carries a rank value of $20,470 and the strongest eligible early protocol left off carries $18,704: a gap of **+$1,766**, the right way round. The board is 200 rows — the 40 watchlist protocols and 160 early finds below the $50M watchlist floor — with the 24 protocols that already have a live token set aside.

## Pool hygiene

Before anything is scored, the candidate pool (226 protocols: the watchlist plus every rankable protocol below the floor) is cleaned by three rules that use snapshot fields only — no external lists, no fitted parameters:

1. **structural** — an exchange (category `CEX`) or a versioned pool of another protocol never takes a seat; the same test the early pool always used, now applied to the watchlist seats too.
2. **family-issued** — a candidate whose brand family already has a token in this snapshot (a sibling entry records a positive market cap) is removed: the brand has issued, whatever this sub-entry's own fields say.
3. **family-seat** — one seat per brand family: when two surviving candidates share a brand head, only the higher rank value keeps the seat.

A brand family is read off the slug alone — the first token after version tokens are dropped, with generic English heads (`project`, `the`) forming no family. On this snapshot the rules removed **17 candidates** (0 structural, 7 family-issued, 10 family-seat): Kava Mint, Manta CeDeFi, Mantle Restaking, MetalX Swap, Polygon zkEVM Bridge, Starknet BTC Staking and Flying Tulip ftUSD lost to issued siblings; three Exponent entries became one, and Felix, Hylo, Hyperbeat, Katana, marginfi, Plasma, Stellar and UltraYield each gave up a second seat. Every removal, and every one of the 104 multi-member families the rule found, is listed in [`docs/pool-hygiene.md`](docs/pool-hygiene.md) so each merge can be audited by eye.

Only `CEX` is excluded as a category. Eleven categories hold board rows without a single issued member in this snapshot (Farm and Anchor BTC among them); that is evidence of rarity, not proof of structural non-issuance, so they stay eligible — and their rarity is priced smoothly by the propensity model's category issuance rate instead of by a ban invented from absence.

## The launch propensity — and the rule that was fixed before it ran

**The pre-registered rule.** Before the model was trained, this was written down: the propensity may enter the ranking only if it validates out of sample — a stratified 5-fold cross-validated AUC of at least **0.60** on the snapshot's own issued/unissued split. Below the bar, the board would keep the previous ranking key (implied value alone) and this section would report a negative result with the model's full details. The bar was not moved after the number was seen.

**The model.** The label is the snapshot's own: 128 protocols record a positive market cap (issued), 630 record none (unlabelled). The features are five parameters' worth and nothing else: log TVL, log record age (missing ages take the sample median), the protocol's category issuance rate — the share of its category that has issued, shrunk toward the global rate (128/758) with the same k = 6 discipline the multiples use — and the size × age interaction, under an L2 penalty. Training is full-batch gradient descent from a zero start with a fixed step count, in this repository, with no external dependencies: two runs of the program produce byte-identical output, model included.

**The result.** Cross-validated AUC **0.633** — over the bar. Leave-one-category-out AUC **0.606** across the 29 categories that hold both classes, so the signal is not one category carrying the rest. The propensity is therefore in the ranking: rank value = propensity × implied value, both printed per row. The bar matters and is close: at a hypothetical 0.65 bar the model would have failed, and [`docs/sensitivity.md`](docs/sensitivity.md) shows the board that would have resulted (Spearman 0.80 against this one — the propensity is doing real work, which is exactly why it had to earn its place).

**What the propensity is not.** This is positive-unlabelled learning, and its limits are printed rather than smoothed over. The 630 "unlabelled" protocols are not known non-issuers — some will issue after the snapshot — so the model learns *resemblance to the already-issued*, not a probability of issuing. The issued sample is also selected: protocols that issued with incentive campaigns carry inflated TVL, so the resemblance being measured is partly resemblance to a marketing event. A low propensity (Steakhouse Financial, the board's #1, scores 0.04 — Risk Curators have issued once in 39 records) means "protocols that look like this have rarely issued yet", and the board keeps such rows visible precisely because the implied-value half still speaks for them. One more limit, stated plainly because the fields cannot fix it: a static logistic model on a single snapshot estimates a **cumulative incidence** — the share of lookalikes that have issued *by the snapshot date* — not a hazard rate for issuing next. An old unissued protocol has had more time to accumulate that incidence, so a positive age coefficient would tilt the board toward "old and still unissued", which may be the opposite of imminent. The measured age coefficient and its direction are reported with the diagnostics below, and read with that warning attached.

## Version 4.1: four decisions, registered before they were run

This patch exists because a second review round — fed the first round's verified numbers instead of a method summary — moved the weakest link. Four decisions were open. Each rule below was written into this README, and committed, **before** the corresponding computation was run; the results follow the rules in the same sections, and a result that flips a decision is reported as a flip, with its reason, not edited away.

**Rule A — the propensity's bar, audited.** The 0.60 CV-AUC bar above stands. Two additions: (i) a leakage audit of the cross-validation itself — the category issuance rate and the feature standardisation must be computed inside each training fold, verified by reading the code and by a label-flip probe (flipping one held-out row's label must not move its own out-of-fold score); if leakage is found, the AUC is recomputed with the fix and the original bar applies to the corrected number. (ii) A bootstrap 95% confidence interval for the CV AUC: 2,000 resamples of the out-of-fold scored pairs, percentile interval, PRNG mulberry32 with seed 20261201. The interval is reported either way; it does not move the bar. If the corrected AUC falls below 0.60, the propensity leaves the ranking key (it stays as a printed column) and this section says so.

**Rule B — a size-conditional multiple, adopted only if it wins out of sample.** The scale check below shows the observed ratio collapsing at the top TVL deciles, so the constant multiple gets a challenger with a pre-registered form: `log(mcap) = a_category + b · log(TVL)` over the same 128-protocol calibration sample. The slope b is a two-pass Theil–Sen estimate (pooled, then on category-demeaned log market cap), shrunk toward 1 by precision weighting — `b* = (b/σ² + 1/τ²) / (1/σ² + 1/τ²)` with the prior scale τ = 0.25 fixed here and σ the bootstrap standard error of b (2,000 resamples, seed 20261201; the percentile interval is reported). Each category intercept is the median of `log(mcap) − b* · log(TVL)` over its samples, shrunk toward the global median residual with the same k = 6, and a category with no samples uses the global intercept. Predictions clip TVL to the calibration sample's [p5, p95] before use, and the effective multiple — `exp(a + (b* − 1) · log TVL)` — is clamped to the same [0.02, 1.5] band as before. **Adoption rule:** both models are refit inside slug-dealt 5-fold cross-validation over the calibration sample (the fold-internal slope shrinkage uses 500 bootstrap resamples, same τ); the size-conditional multiple is adopted **only if its out-of-fold log-RMSE is strictly smaller** than the constant multiple's. Either outcome is published, with both numbers.

**Rule C — synthesis diagnostics.** Because the rank value multiplies a propensity and a valuation that both lean on log TVL and on category, the patch reports, in `docs/diagnostics.md`: the final key's net elasticity to log TVL across the board's rows (flagged in the open if it comes out negative or within ±0.05 of zero); a variance decomposition of log rank value into TVL, multiple, propensity and remaining-multiplier terms by covariance shares, with a per-term ablation (each term neutralised in turn, Spearman against the production board); and the category-level Pearson correlation between a category's issuance rate and its valuation intercept. If that correlation exceeds 0.8, the diagnostics publish the drop-one comparison (the propensity refit without its category-rate feature) — published, not adopted; dropping a term is a separate decision.

**Rule D — an end-to-end hidden-label backtest.** The whole production pipeline, in its final form after Rules A and B, is stress-tested the only way a single snapshot allows: 24 repeats (mulberry32, seed 20261201); each repeat disguises 26 of the 128 issued protocols (20%) as unissued — all three token fields cleared, exactly as genuine pre-token rows appear — retrains everything on the remaining data, and ranks the disguised protocols against the genuinely unissued candidates that survive hygiene. Four keys are compared on identical footing, as pure rankings over the post-hygiene candidate pool: the production key, pure TVL, the constant-multiple key (implied value alone), and propensity × constant multiple. Reported per key: the disguised protocols' median rank percentile and their recall@200, each with the empirical 95% band across repeats. **Presentation rule:** the outcome is written into `docs/backtest.md` and summarised here whatever it shows; if the production key's recall@200 does not beat pure TVL (bands overlapping or worse), that sentence is printed as-is — the backtest validates resemblance to the already-issued, not future issuance, and no accuracy promise is made from it.

## The implied value

    implied = TVL × observed mcap/TVL proxy × growth × maturity × breadth × standing × credibility

The proxy is **measured from the snapshot itself**: the 128 protocols that already trade with a recorded market cap give a global median market cap of **0.2138× TVL** and a median per category across 34 categories (Lending 15 samples, Dexs 11, CEX 9, ...). Each category's proxy is its own median **shrunk toward the global figure in log space** — `exp((n·ln own + k·ln global) / (n + k))` with k = 6 — so a one-sample category (Chain, n = 1, used 0.3122) sits close to the global figure instead of shouting, and the blend respects the fact that these are ratios: the previous version blended them on a linear scale, which systematically over-weights the global figure's distance. The proxy is clamped to [0.02, 1.5]. It remains an observed relationship among protocols that already issued — not a prediction of what an unissued protocol's market cap will be, on the day it issues or any other.

### The scale check, in the open

A constant per-category multiple assumes size does not bend the ratio. The issued sample, split into TVL deciles, says how true that is:

| TVL decile | TVL range | n | median mcap/TVL |
| --- | --- | --- | --- |
| 1 | $5.0M – $7.1M | 12 | 1.003 |
| 2 | $7.3M – $8.8M | 13 | 0.321 |
| 3 | $9.6M – $11.0M | 13 | 1.434 |
| 4 | $11.1M – $15.0M | 13 | 0.132 |
| 5 | $17.0M – $31.7M | 13 | 0.367 |
| 6 | $33.4M – $50.0M | 12 | 0.249 |
| 7 | $51.2M – $85.9M | 13 | 0.172 |
| 8 | $88.2M – $159.8M | 13 | 0.131 |
| 9 | $201.0M – $1.1B | 13 | 0.044 |
| 10 | $1.1B – $26.3B | 13 | 0.032 |

Read honestly: the extreme decile medians stand 45× apart. There is no smooth size curve — the first eight deciles bounce between 0.13 and 1.43 on samples of about thirteen — but the top two deciles fall to 0.044 and 0.032, so at the very large end the constant multiple most likely **overstates**. The constant multiple is kept for this version: the alternative, a fitted size curve over 128 noisy points, would trade a stated assumption for an unstated one. The caveat travels with the number — it is printed on the dashboard next to the calibration — and the question is flagged here, with this table as its evidence, for the next version's decision rather than silently absorbed.

## Reading the board: the five multipliers

- **Growth** starts from the week's TVL change, but a raw 7-day percentage is close to meaningless across sizes, so it is adjusted first: inside the protocol's own category, its log return is shrunk toward the category's **median** log return with a TVL-dependent weight, `α = 0.5 + 0.5q` — a $5M protocol keeps only about half of its own week, a $500M protocol nearly all of it. The shrunk return is then clipped to ±30% and applied as a log multiplier around 1.0, so +30% and −30% weeks move the value symmetrically (×1.357 / ×0.741) instead of the raw asymmetry.
- **Maturity** is a segmented utility of the record's age: under 30 days ×0.5, then a straight ramp to ×1.10 at one year, a plateau to two years, then a decay to a ×0.85 floor past four years — the last segment a discount for a record that has existed for years and still has not issued. A missing listing date scores the neutral ×1.0 and carries the `age-unknown` tag.
- **Breadth** pays for distinct chain names only: 1 chain ×1.0, 2 ×1.1, 3–4 ×1.2, 5–9 ×1.3, 10+ ×1.4.
- **Standing** blends the protocol's TVL percentile inside its own category with its percentile across the whole field (categories under 8 members defer to the field), mapped to ×[0.80, 1.20] — where a protocol stands among its peers, category-relative by construction.
- **Credibility** is ×1.0 when the record is complete and ×0.9 when a field the model leans on is missing or unusable.

Worked example, the board's #1: Steakhouse Financial — TVL $2.75B × Risk Curators proxy 0.3114 (one issued sample, shrunk hard toward the global figure) = $857.6M base, × growth 0.9859 × maturity 1.0 × breadth 1.2 × standing 1.0564 × credibility 1.0 = **$1.07B implied**, × propensity 0.0418 = **$44.8M rank value**. Every row's detail view shows its own arithmetic the same way.

## Signal tags

Tags are category-relative where the signal is relative: a spike is measured against the protocol's own category, never against the whole field.

| tag | meaning |
| --- | --- |
| `category-spike` | 7d change ≥ +50% and a robust z ≥ 3.5 against the category's median log return (6 rows) |
| `category-crash` | 7d change ≤ −30% and a robust z ≤ −3.5 the same way (1) |
| `growth-outperformer` | inside its category, growth percentile beats TVL percentile by ≥ 30 points (59) |
| `steady-growth` | adjusted 7d change in [+2%, +15%] (22) |
| `golden-window` | record age 180–540 days (116) |
| `young` | record age < 180 days (39) |
| `veteran` | record age > 1,095 days (6) |
| `age-unknown` | no listing date in the record (9) |
| `category-leader` | top TVL in its category (12) |
| `broad-chain-coverage` | 10+ distinct chain names (4) |
| `extreme-chain-footprint` | footprint ≥ 85 and a chain-count z ≥ 2 inside the category (4) |
| `multi-chain` | 3+ distinct chain names (31) |
| `single-chain` | exactly one chain name (121) |
| `no-momentum-data` | no usable 7-day change recorded (1) |

The two absolute-surge tags of earlier versions stay retired, on evidence: measured against this snapshot they fired on zero rows, while the category-relative pair above fires where a move is actually unusual for the company it keeps. The thresholds behind the relative pair were audited for flip sensitivity in `docs/sensitivity.md`: moving the spike/crash z between 3.0 and 4.0 changes **zero** board rows' tag sets (the nearest case sits at z = 4.16, past both), and the growth-shrinkage floor α ∈ {0.3, 0.7} flips zero growth-outperformer flags.

## Risk

Risk is a property of the evidence and the momentum, not of the protocol's quality: missing momentum data, a thin record and no token evidence push it up; a category crash caps it at medium; a clean, complete, steady record is what earns low. On this board: 12 low, 145 medium, 43 high.

## The radar score is a diagnostic, not the ranking

Each row also carries a five-dimension radar score (size 30 · growth 30 · maturity 15 · breadth 10 · credibility 15). It is displayed **after** the board's explanation, is labelled on the dashboard as a diagnostic portrait, and does not enter the ranking in any way — it exists so a reader can see a row's shape at a glance. Token evidence (`confirmed` / `likely` / `unverified` — the house watchlist's own rule and the record's three token fields agreeing) is likewise a **pool filter**, stated in one sentence in the board's explanation and no longer displayed as a score: a row is on the board only while the snapshot records no token for it. On this board: 40 confirmed, 99 likely, 61 unverified.

## The opportunity matrix and the dashboard

The dashboard's matrix plots every board row — TVL (log) across, growth quality up, bubble size by implied value, colour by risk, a ring for growth outperformers — beside the filterable, sortable board table, each row opening a detail view with the record, the full multiplier arithmetic including the propensity step, the radar portrait, and a farm plan: tasks, official links to verify, and a timeline that says plainly what a record cannot tell you (no snapshot field dates a launch). The view exports to CSV and JSON, carries its state in the URL hash, and works from `file://` with no network.

## Sensitivity: how much of this board is the parameters?

[`docs/sensitivity.md`](docs/sensitivity.md) re-runs the production program with one knob turned at a time, offline, against the sealed snapshot. The headline numbers, against the production board: the shrinkage constant k ∈ {3, 12, 24} moves the ranking to Spearman 0.98–0.99 with board membership ≥ 98% shared; both clamp variants change **nothing at all** (no used multiple sits near either bound); the log-space median and the trimmed mean land at Spearman 0.999 and 0.985; the previous version's linear shrinkage lands at 0.983; dropping any one of the five largest calibration categories entirely lands at Spearman ≥ 0.98. The one choice that genuinely moves the board is the propensity itself (bar at 0.65 → Spearman 0.80), which is why it, alone among the parameters, had to clear a pre-registered bar. For reference, the production board's Spearman against a pure TVL ordering of its own rows is 0.71 — the model is not a TVL table with extra steps, and the sensitivity document shows its work either way.

## What changed from the previous version

Measured, not asserted (same snapshot, the two boards compared): board membership Jaccard **0.826** (181 of 200 rows shared; 19 in, 19 out — 16 of the departures are the hygiene removals), full-ranking Spearman **0.669**, top-10 overlap 4 of 10. Decomposed: hygiene plus the log-space shrinkage alone give Spearman 0.904 against the old board; the propensity step then moves it to 0.669 — the top of the board is reordered by resemblance, not by size. Steakhouse Financial keeps #1 on sheer scale despite a low propensity; USDD passes Gauntlet for #2; OnRe and OpenTrade enter the top 5 from #12 and #15. The cutoff inversion is fixed (+$1,766, above). The global multiple did not move (0.2138 in both versions — the median itself is unshrunk in both; what changed is how category medians blend toward it).

## What this model knows / does not know

| The snapshot tells it | The snapshot does not tell it |
| --- | --- |
| A protocol's TVL at one instant | Whether that TVL is net inflow or mercenary capital passing through |
| One 7-day TVL change per protocol | The daily path inside that week — no one-day pulse can be detected, so extremes are clipped and shrunk, never "detected" |
| The names of the chains a protocol lists | TVL per chain — no concentration index (HHI, effective chain count) is computable, and none is claimed; the footprint column is coverage only |
| The recorded market cap of protocols that already issued | FDV, circulating supply, or what an unissued protocol will be worth |
| Which token fields (market cap, Gecko id, symbol) are recorded | A TGE date, or proof that no token exists — "no token recorded" is the record's statement, not a fact about the world |
| Which protocols already issued, and how the unissued resemble them | Whether an unlabelled protocol will issue later — the propensity measures resemblance to the issued, under positive-unlabelled limits |

## Repository layout

    main.ts               the program: one command, no arguments beyond the snapshot path
    lib/model.ts          the whole model — multiples, growth, hygiene, propensity, board, radar, dossier data
    dashboard/            the static dashboard (index.html, app.js, style.css) — no build step, no dependencies
    screenshots/          three captures of the built dashboard, regenerated for this version
    docs/pool-hygiene.md  the candidate-pool audit: every rule, family and removal
    docs/sensitivity.md   the sensitivity appendix: every variant, with its method
    tools/audit.ts        the offline tool that generates the two documents from the snapshot
    vendor/               make.fun's own dossier library, unmodified

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22 or newer, nothing to install: the program is TypeScript the runtime executes directly, and the only import outside the standard library is the vendored dossier library. The audit documents regenerate the same way: `node tools/audit.ts --input <snapshot.json>`.

Reproducibility is a hard requirement, and it is checked, not hoped for: the propensity training is fixed-iteration gradient descent from a zero start, the cross-validation folds are dealt by slug order, and two consecutive runs of the program on this snapshot produce **byte-identical** `board.json`, `data.js` and `dossier.json`.

## Judgement calls

- **One key for admission and ranking.** The inversion was not a tuning problem; it was two keys disagreeing. Any future admission rule must be stated in the eligibility sentence and measured against the footer it produces.
- **A propensity that had to earn its place.** A launch model was deliberately *not* built in earlier versions — there are no launch dates or outcomes to learn from, only an issued/unissued split. It is built now because the criticism was correct that raw size is not a launch signal, and it is fenced: five parameters, a pre-registered out-of-sample bar, both halves of the rank value printed per row, and its positive-unlabelled limits stated where its result is reported.
- **Family hygiene from slugs alone.** Crude, parameter-free and fully listed, so a wrong merge is visible and disputable; the alternative (an external brand database) would import facts the snapshot does not carry and could not be audited from the repository.
- **No category bans beyond CEX.** Absence of an issued member is rarity, and rarity is priced by the issuance-rate feature; a ban list built from absence would be a conclusion wearing a rule's clothes.
- **Log-space shrinkage for ratio quantities.** Multiples are ratios; blending them geometrically is the version of the same discipline that respects the data type. The sensitivity appendix shows the board barely notices (Spearman 0.983) — it is kept because it is right, not because it is load-bearing.
- **The constant multiple stays, with its caveat attached.** The scale check's top deciles are a genuine open flank; segmenting the multiple on 128 noisy points would hide the same uncertainty under more parameters. The next version should decide it with this README's decile table in front of it.
- **Display scores demoted, not deleted.** The radar portrait and the footprint remain useful reading aids; what changed is that nothing on the page can be mistaken for the ranking key, and the token-evidence score — the one number a reader could most easily misread as a launch probability — is gone from the display entirely.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
