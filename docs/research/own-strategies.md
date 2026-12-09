# Our own strategies

These are strategies we designed ourselves, as opposed to ones taken from a book, a course or the team.

They follow the same rules as everything else:

- the spec is pre-registered before the first real-data run;
- every run is logged in REGISTER.md;
- the gates are the same as for every other strategy;
- each one counts as a trial in the deflated-Sharpe total.

---

## AT-01: trend-regime breakout with an ATR chandelier

**Status:** pre-registered 2026-12-09 as [`specs/AT-01@binance-top30-pit.json`](specs/AT-01@binance-top30-pit.json) (engine revision 2026-12-08: random slot order, seed 1). Code: `packages/backtest/src/strategies/at-01-regime-breakout.ts`. Before the spec, it ran only in unit tests on synthetic candles.

### Rules (daily, long only)

| Part         | Rule                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------- |
| Regime       | EMA(50) above EMA(200) on the signal close                                                  |
| Setup        | the close is above every close of the prior 50 days                                         |
| Entry        | market, next open                                                                           |
| Initial stop | signal close − 3 × ATR(20)                                                                  |
| Trail        | 3 × ATR(20) below each close, raised only (a chandelier on closes)                          |
| Exit         | the stop, or the next open after EMA(50) closes below EMA(200)                              |
| Sizing       | engine: 1% risk per trade on the stop distance; up to 5 positions; fair (seeded) slot order |

### Why each piece is there

**What we already measured**

- On the survivorship-free top-30 universe, the only two strategies with a positive estimate are slow, daily, long-only trend followers: BASE-3 and PA-14.
- Everything faster or counter-trend lost money after costs.
- Both survivors have the same weakness: too few trades, carried by a handful of outliers.
  - On top-30, 3 of BASE-3's trades carry 88% of its net R.
  - PA-14's confidence interval still includes zero.

**What each rule does**

1. **The regime filter (EMA 50 > 200)** keeps the one filter that held up, and stays out of long bear phases. It's BASE-3's filter.
2. **The entry on a fresh 50-day closing high** is the main change from BASE-3.
   - BASE-3 buys as soon as the filter flips and holds through every pullback.
   - AT-01 waits for momentum to resume, so it enters more often and on more coins.
   - The goal is more independent trades and less dependence on 3 outliers.
3. **The stop and trail scale with volatility (3 × ATR(20)).**
   - PA-14's fixed 20% trail is too wide for a quiet large-cap and too tight for a volatile small-cap.
   - Scaling by ATR keeps the risk per trade comparable across coins.
   - Locking in gains and re-entering on the next breakout replaces BASE-3's long giveback.
4. **No profit target.** Trend returns are fat-tailed, and capping winners kills the edge that exists.
5. **Daily bars, long only.** Costs killed every shorter timeframe we tried, and the live venue (MEXC spot) is long only.

### What is ours and what is borrowed

- The building blocks are standard: EMA 50/200 regime, Donchian-style breakout, chandelier exit.
- The defaults are the textbook values, picked before any AT-01 run. They were not fitted.
- **Disclosure:** the design was informed by the 2019–2024 in-sample results of BASE-3 and PA-14. AT-01's in-sample numbers are therefore biased upward. The evidence that counts is, in order:
  1. out of sample (2024-01 → 2025-06);
  2. the cross-feed;
  3. the sealed period (from 2025-06);
  4. forward paper trading.

### Hypothesis

On `binance-top30-pit` daily bars, the rules above earn positive net expectancy after costs:

- at least +0.10R per trade over at least 200 trades;
- profit factor of at least 1.25;
- at least 3 of 5 years positive;
- no symbol above 40% of profit;
- beats matched random entries.

It must then survive the robustness, OOS and sealed gates (BACKTEST-PLAN §3).

**The other half of the claim:** AT-01 spreads its profit over many more trades than BASE-3. That will be reported as the share of net R carried by the top 3 trades, and that share should be well under BASE-3's 88%.

### Trial accounting

- AT-01 is a user-requested trial, on top of the plan of 6.
- If it fails, it is logged like every other failure.
- A variant counts as a new trial only if it changes a rule. Re-running the same rules on another universe or the sealed period is not a new trial.

### Result, in-sample (R-0022, 2026-12-09): FAIL on trade count only

| Gate | Result |
| --- | --- |
| 1, IS backtest | **FAIL**: 171 trades (need ≥ 200). Everything else in the gate passes: +0.494R per trade (95% CI +0.15 to +0.93), PF 2.22, 4 of 5 years positive (2022 −6.5R), largest coin BNB 28% |
| Ruin | pass: equity never below its start |
| 2a, neighbourhood | pass: all 10 ±20% neighbours keep ≥ 70% (worst: breakoutLookback 40 → +0.386R) |
| 2b, costs ×2 | pass: +0.473R, PF 2.14 |
| 2d, Monte Carlo | pass: p95 drawdown 10.8% (14.2R), p95 losing streak 12 |
| 2e, slot order (info) | 167–171 trades, +0.51R to +0.56R over 5 other seeds; 83% of 1002 signals blocked by the 5-position cap |
| 3, placebo | pass: percentile rank 100 (placebo p95 +0.263R) |
| 5, cross-feed | pass: Coinbase BTC/ETH +0.673R vs Binance +0.638R |
| 6, DSR (info) | 0.999 over 11 trials |

**The secondary claim holds.** The 3 best trades make 49% of net R, against 90% for BASE-3 on the same universe (LEADERBOARD.md). 8 of 10 half-years are positive.

**What it means:**

- The 200-trade bar is not relaxed, so AT-01 does not go to OOS.
- The shortfall comes from capacity: the 5-position cap blocked 83% of its signals.
- A version with more slots would be a **new trial**: a new id, its own spec, and counted. One caveat applies to it: crypto trends move together, so extra simultaneous trades are correlated and add less evidence than their count suggests.
- A forward paper bot (`at01-mexc-majors`, MEXC majors, 1% risk, compounding) started on 2026-12-09.

---

## AT-01B: AT-01 with 10 position slots

**Status:** pre-registered 2026-12-09 as [`specs/AT-01B@binance-top30-pit.json`](specs/AT-01B@binance-top30-pit.json), after R-0022 and before any AT-01B run. It is a new trial.

**The only change:** the engine's maximum number of concurrent positions goes from 5 to 10 (`--max-positions 10`). Rules, parameters, costs, 1% risk, the 100% notional cap, the universe and the pass bars are all unchanged.

**Why:** AT-01 passed every gate except the 200-trade bar, and its 5-slot cap blocked 83% of its 1002 signals. Whether the edge holds when more of those signals are taken is a direct, mechanical question.

**Hypothesis:** with 10 slots, AT-01's rules on `binance-top30-pit` daily pass the plan §3 in-sample gates: ≥ 200 trades, ≥ +0.10R, PF ≥ 1.25, ≥ 3 of 5 years positive, no coin above 40%, beats placebo, and survives the neighbourhood and cost checks.

**Caveats written before the run:**

- This variant was chosen *because* AT-01 fell short on trade count. It is counted as a trial, so the DSR bar rises.
- Crypto trends move together, so extra simultaneous positions are correlated. 200+ trades taken in the same rallies are fewer independent observations than the count suggests.
- With 10 positions at 1% risk each, up to 10% of equity is at risk at once, against 5% for AT-01. The Monte Carlo drawdown gate (p95 < 30%) checks that this stays survivable.
- If it passes, the next step is OOS (2024-01 → 2025-06), once. If it fails, there is no AT-01C tuned toward the bar.

### Result: in-sample PASS (R-0023), out-of-sample FAIL (R-0024). AT-01B is dead.

**In-sample, 2019–2023: PASS.** This is the first strategy to pass Stage 1 and the robustness gates.

- 257 trades, +0.419R per trade (CI +0.155 to +0.736), PF 2.03.
- 4 of 5 years positive; the largest coin is BNB at 24%.
- Placebo rank 100; all 10 neighbours keep ≥ 70%; costs ×2 → +0.399R.
- p95 Monte Carlo drawdown 12.7%; cross-feed pass.

**Out-of-sample, 2024-01 → 2025-06, run once: FAIL.** 90 trades, **−0.076R** per trade, PF 0.86.

**Why, from the run (descriptive, not used for tuning):**

| Split | Trades | Net R |
| --- | --- | --- |
| 2024 | 74 | +3.8R (about +0.05R per trade) |
| 2025 H1 | 16 | −10.6R |
| BTC and ETH | 10 | +6.0R |
| Altcoins | 80 | −12.8R |

- 2024–25 was a BTC-led market with no broad altseason, so breakouts on alts kept failing.
- The in-sample edge leaned on the 2020–21 alt rallies: 2021 alone made +65.8R.

**Lessons:**

1. A clean in-sample pass with placebo rank 100 can still fail in the next regime. That is what the OOS split is for, and it stopped AT-01B before any real money.
2. Trend breakouts on altcoins look regime-dependent. A future idea, as a *new* pre-registered trial and not a rescue of AT-01B: a market-regime filter (for example, BTC above its own 200-day average, or alt breadth) decided before looking at OOS details. The OOS window is now used, so such an idea could only be judged on the sealed period and forward paper trading.
3. As pre-registered, there is no AT-01C tuned toward this OOS result.

The forward paper bot `at01-mexc-majors` keeps running as a tracking bot. Its rules equal AT-01 on MEXC majors, and with 10 coins the slot cap rarely binds.
