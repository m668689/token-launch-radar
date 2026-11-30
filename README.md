# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/m668689/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/m668689/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot of the protocol universe and scores every protocol that records no token yet with a stated implied-value model — TVL × a category multiple **measured from the snapshot's own trading protocols** (the median market cap ÷ TVL per category, shrunk toward the global median when a sample is thin), adjusted for 7-day growth as a clipped log return, a segmented maturity utility over the record's length, chain breadth, the protocol's TVL percentile blended between its category and the whole field, and a credibility discount for how well the snapshot describes the row. It hands back a ranked board of 200 protocols — each with its signal tags, a risk level, a five-dimension radar score (size 30 · growth 30 · maturity 15 · breadth 10 · credibility 15, missing inputs shrunk toward neutral rather than scored zero), a token-evidence tier (confirmed, likely or unverified — "no token recorded" is not "confirmed unlaunched"), the model's full per-factor working, and a farm plan sized and worded from those tags — plus a static dashboard with category, risk and signal filters, an opportunity matrix, CSV/JSON export of the current view and seven sort orders to read it in. The implied value is a heuristic, not a market valuation.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
