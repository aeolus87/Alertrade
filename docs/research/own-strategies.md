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

---

## AT-02: bear-regime breakdown, short only (the mirror of AT-01)

**Status:** pre-registered 2026-12-09 as [`specs/AT-02@binance-top30-pit.json`](specs/AT-02@binance-top30-pit.json), before any AT-02 run. It is a new trial.

### Rules (daily, short only)

- **Regime:** EMA50 below EMA200 on the signal close.
- **Setup:** the close is below every close of the prior 50 days (a fresh 50-day closing low).
- **Entry:** short at the next open.
- **Initial stop:** 3 × ATR(20) above the signal close.
- **Trail:** 3 × ATR(20) above each close, lowered after each close and never raised.
- **Exit:** the stop, or the next open after EMA50 closes back above EMA200.
- **Engine:** 10 position slots (`--max-positions 10`), 1% risk, the standard costs (0.1% fee per side, 5 bps slippage, 10 bps on stops), the 100% notional cap.

The parameters are AT-01's, copied unchanged. Nothing was fitted.

### Why

All four paper bots are long only. In December 2026 every coin they watch is deep in a downtrend: EMA50 is below EMA200, and prices sit 30–40% under their 200-day EMA. So the bots sit flat and the forward test collects nothing.

AT-02 asks a direct question: does the same trend logic, mirrored, have an edge on the way down?

### Hypothesis

On `binance-top30-pit` daily, AT-02 passes the plan §3 in-sample gates. Those are the same bars as every other strategy:

- ≥ 200 trades, ≥ +0.10R per trade net, PF ≥ 1.25;
- ≥ 3 of 5 years positive, and no coin above 40% of profit;
- beats placebo, and survives the neighbourhood and cost checks.

### Extra checks for shorts, added before the run

The engine flatters shorts in two ways that do not affect longs. AT-02 needs both checks below to pass, in addition to the gates above:

1. **Funding stress.** The engine has no funding or borrow cost. Shorting crypto in practice means perpetual futures, which charge funding.
   - The check charges every short 0.03% of its notional per day held. That is the default 0.01% per 8 hours, assumed always paid by shorts.
   - In R, the charge per trade is (entry price ÷ risk per unit) × 0.0003 × days held.
   - **Bar:** expectancy after this charge stays ≥ +0.10R.
2. **Delisting check.** A position on a listing that stops trading is held at its last close until the run ends. For a short on a coin that collapsed and was delisted, that books a windfall a real exchange might not have paid.
   - The check drops every trade with exit reason `end`. That covers both the delisted holds and the trades still open at the window's end.
   - **Bar:** expectancy without those trades stays ≥ +0.10R.

### Caveats written before the run

- **Not independent of AT-01.** The design is AT-01 mirrored, chosen after the AT-01 and AT-01B results (R-0022 to R-0024). It counts as a trial, so the deflated-Sharpe bar rises.
- **The year gate is a likely weak point.** The in-sample window 2019–2023 has one clear bear year (2022), plus the crashes of 2019 H2, March 2020 and May 2021. Mostly-up years will likely lose on the short side, so passing "3 of 5 years positive" is hard by construction. The gate stays as written.
- **Spot prices stand in for perpetual futures.** Perpetuals track spot closely, but not every top-30 coin had a perpetual at every point in time.
- **Short squeezes.** Squeezes can gap through a stop. The engine fills a gapped stop at the open, plus 10 bps.
- **Few OOS trades expected.** The out-of-sample window (2024-01 → 2025-06) was mostly a bull market, so it will have few short signals.
- **What happens next.** If AT-02 passes in-sample, OOS runs once with the same settings. If it fails, there is no AT-02B tuned toward the bar.

### Result, in-sample (R-0025, 2026-12-09): FAIL. AT-02 is dead.

195 trades, **−0.053R** per trade (95% CI −0.17 to +0.08), PF 0.87. It failed the trade count, expectancy, profit factor, year, neighbourhood, cost and placebo gates. The placebo rank was 79, below the random-entry p95.

| Year | Trades | Net R | Win rate |
| --- | --- | --- | --- |
| 2019 | 40 | −11.4R | 33% |
| 2020 | 37 | −8.7R | 41% |
| 2021 | 21 | −15.5R | 0% |
| 2022 | 50 | +17.0R | 54% |
| 2023 | 47 | +8.2R | 53% |

**The two short checks:** after the funding stress, expectancy is −0.095R. Without exit-reason `end` trades it is −0.052R; only one trade, BCHABC in 2019, ended that way. So neither engine gap flattered this result: it is negative before them.

**Why it fails (descriptive, not used for tuning):**

- **Shorts rarely ran.** The win rate is 41%, but the average win is only +0.84R against an average loss of −0.67R, so it needs about 45% to break even.
  - Only 38% of trades ever reached +1R in open profit.
  - 175 of 195 trades ended on the trailing stop.
  - Crypto downtrends bounce hard, so a trail 3 ATR above the close gets hit in the first relief rally.
- **2021 shows the danger.** That year had sharp mid-cycle crashes inside a bull market. All 21 shorts lost.
- **The edge appeared only in the 2022 bear year and its 2023 tail.** That fits the earlier pattern (F1, F4, F5): on crypto, the short side of the same rule is weaker than the long side.

**Lessons:**

1. Mirroring a long trend system does not give a short edge on crypto, so the paper bots stay long only.
2. In a bear market, being flat is the result. Without a tested short edge, waiting is the honest position.
3. As pre-registered: no OOS run, and no AT-02B tuned toward the bar.

---

## AT-03: AT-01 with a BTC regime filter (BTC above its 200-day average)

**Status:** pre-registered 2026-12-09 as [`specs/AT-03@binance-top30-pit.json`](specs/AT-03@binance-top30-pit.json), before any AT-03 run. It is a new trial.

### Rules (daily, long only)

- **Coin rules:** exactly AT-01's, with AT-01's parameters:
  - the coin's EMA50 is above its EMA200, and the close beats every close of the prior 50 days;
  - entry at the next open;
  - stop and trail 3 × ATR(20);
  - exit at the next open after the coin's EMA50 closes below its EMA200.
- **Market filter (new):** a new entry also needs BTC's previous daily close to be above the 200-day simple moving average of BTC closes.
  - It uses the previous day so the filter is identical in backtests and in the paper bot, whatever order the coins are processed in (`StrategyContext.peer`, ENGINE-REVISIONS.md).
  - If BTC is missing from the run, or its previous bar is missing, there is no entry.
- **The filter gates entries only.** Open positions keep AT-01's exits.
- **Engine:** 10 position slots (as AT-01B), 1% risk, standard costs, the 100% notional cap.
- `btcSma` = 200 is the textbook value, set before any run. The neighbourhood check moves it ±20% (160 and 240).

### Why

- AT-01B passed in-sample and failed out-of-sample (R-0024): altcoin breakouts kept failing in 2025 H1 while BTC led.
- A market-regime filter is the standard answer, and "BTC above its 200-day average" is its most common form. The idea is that altcoin breakouts work when the whole market is healthy, and BTC's long-term trend is the simplest measure of that.

### Hypothesis

On `binance-top30-pit` daily, AT-03 passes the plan §3 in-sample gates, the same bars as every strategy:

- ≥ 200 trades, ≥ +0.10R per trade net, PF ≥ 1.25;
- ≥ 3 of 5 years positive, and no coin above 40% of profit;
- beats placebo, and survives the neighbourhood and cost checks.

### Validation plan, fixed before the run

Each step must pass for the next to run. Any fail ends AT-03, with no tuned AT-03B.

1. **In-sample, 2019–2023:** the gates above.
2. **Out-of-sample, 2024-01 → 2025-06, once:** the standard OOS gates. This window is **not clean evidence**, because the filter idea came from AT-01B's failure there. A pass is required but counts for little. A fail is strong evidence against, because the contamination works in the strategy's favour.
3. **Sealed holdout, 2025-06-01 → the last closed daily bar, once (`--unseal`):** the standard gates. This is the real test.
   - **Disclosure:** on 2026-12-09 I saw the current market while checking the paper bots: BTC fell from about $84k in October to $47k, and every major is below its 200-day EMA.
   - A BTC filter keeps AT-03 out of new entries in such a crash, and I knew that before writing this.
   - So the last two or so months of the sealed window (about 10%) are partly seen.
4. **Forward paper trading:** if steps 1–3 pass, a paper bot on MEXC majors. This is the only fully clean evidence.

### Caveats written before the run

- **Not independent.** The design is AT-01 plus a filter chosen after seeing AT-01B's results. It counts as a trial, so the deflated-Sharpe bar rises.
- **Trade count risk.** The filter removes entries in BTC bear phases (2019 H1, March 2020, most of 2022), so the 200-trade bar may fail. The bar is not relaxed, and the slot count is not changed to compensate.
- **The filter decides entries only.** In a crash that starts while BTC is still above its average, open positions rely on their own stops.

### Result: in-sample PASS (R-0026), out-of-sample FAIL (R-0027). AT-03 is dead.

**In-sample, 2019–2023: PASS.**

- 238 trades, +0.426R per trade, PF 2.05.
- Placebo rank 100. All 12 neighbours keep ≥ 70%, including `btcSma` 160 and 240. Costs ×2 → +0.406R.
- p95 Monte Carlo drawdown 11.7%; cross-feed pass. The Coinbase run used BTCUSD as the filter.

**Out-of-sample, 2024-01 → 2025-06, run once: FAIL.** 89 trades, **−0.078R** per trade, PF 0.86. Under the plan, the sealed holdout was **not** run: it stays untouched for AT-03.

**The filter barely changed anything:**

| | AT-01B (no filter) | AT-03 (BTC filter) |
| --- | --- | --- |
| In-sample trades, avg R | 257, +0.419R | 238, +0.426R |
| In-sample 2022 | 12 trades, −6.5R | 3 trades, −0.9R |
| OOS trades, avg R | 90, −0.076R | 89, −0.078R |
| OOS altcoins | 80 trades, −12.8R | 79 trades, −12.5R |
| OOS 2025 H1 | 16 trades, −10.6R | 16 trades, −10.6R |

**Why (descriptive, not used for tuning):**

- BTC closed above its 200-day SMA on 79% of OOS days (76% in 2025 H1), against 56% in-sample and 0% in 2022.
- So the filter cut the 2022 bear market in-sample, but removed only one OOS trade.
- The OOS losses came while BTC was healthy. The problem in 2024–25 was not an unhealthy market. It was a BTC-led market in which altcoin breakouts failed. A BTC-trend filter measures the wrong thing for that.

**Lessons:**

1. The OOS failure of AT-01B is not fixed by a market-health filter. Its in-sample improvement was small, and came mostly from skipping 2022.
2. This is now the second idea aimed at the same OOS failure, after AT-01B itself. Further variants aimed at it (BTC dominance, alt breadth) would be fitting that one window. They could only be judged on the sealed period and forward paper trading, and each would add a trial.
3. As pre-registered: no sealed run, and no AT-03B.

---

## AT-04: relative-strength rotation (cross-sectional momentum)

**Status:** pre-registered 2026-12-09 as [`specs/AT-04@binance-top30-pit.json`](specs/AT-04@binance-top30-pit.json), before any AT-04 performance number was seen. It is a new trial.

A mechanics check ran before registration, and it printed no trades, returns or P&L:

- 261 Sundays in 2019–2023;
- 17 to 30 coins ranked per Sunday (median 30);
- never more than 5 buy candidates.

### Rules (daily bars, decided weekly, long only)

- **Score:** each coin's 90-day return, as of the previous daily close.
- **Rank:** among the universe members at that time (`ctx.members()`), highest first, ties broken by symbol. A coin without a fresh previous bar or without 91 bars of history is left out.
- **Decision day:** every Sunday (UTC). The decision is made at the Sunday close, and orders fill at the Monday open.
- **Buy:** rank ≤ 5 **and** a positive 90-day return. The second condition is absolute momentum: never buy the least-bad coin of a falling market.
- **Sell (Sundays):** rank > 10 **or** the 90-day return ≤ 0. The ranks 6–10 are a buffer that cuts turnover.
- **Stop:** the engine needs one on every trade. It is fixed (no trail) at 3 × ATR(20) below the signal close, and it only guards against a collapse between Sundays.
- **Seasoning:** a coin can be ranked from 91 daily bars of history but bought only from 120 bars (`warmupBars`). A new listing can therefore push others down the ranking before it can be bought itself.
- **Engine:** 10 position slots (the buffer allows up to 10 holdings), 1% risk, standard costs, the 100% notional cap.

All five parameters are common defaults set before any run: 90 days, top 5, top 10, ATR(20), 3 ATRs. None was fitted.

### Why this one

- It is a **new family**. Everything we tested so far trades each coin on its own chart. This one compares coins against each other and holds whichever leads.
- **Outside evidence:** academic studies of crypto returns report a momentum effect. The idea does not come from our own failed runs.
- **A different behaviour:** in a market where only BTC rises, it holds BTC instead of failing altcoin breakouts. In a broad altcoin rally, it holds the leaders.

### Hypothesis

On `binance-top30-pit` daily, AT-04 passes the plan §3 in-sample gates, the same as every strategy:

- ≥ 200 trades, ≥ +0.10R per trade net, PF ≥ 1.25;
- ≥ 3 of 5 years positive, and no coin above 40% of profit;
- beats placebo, and survives the neighbourhood and cost checks.

### Validation plan, fixed before the run

Each step must pass for the next to run. Any fail ends AT-04, with no tuned AT-04B.

1. **In-sample, 2019–2023:** the gates above.
2. **Out-of-sample, 2024-01 → 2025-06, once:** the standard OOS gates.
   - **Disclosure:** I knew this was a BTC-led market, which relative strength should handle well.
   - A pass is required, but it is weaker evidence than a clean OOS.
3. **Sealed holdout, 2025-06-01 → the last closed daily bar, once (`--unseal`):** the standard gates. This is the real test.
   - **Disclosure:** I saw the October–December 2026 crash on 2026-12-09, and absolute momentum exits in such a crash.
   - So about the last 10% of this window is partly seen.
4. **Forward paper trading:** if steps 1–3 pass, a paper bot on MEXC majors. This is the only fully clean evidence.

### Caveats written before the run

- **Not independent of us.** Our own designer chose it, after 13 trials. It counts as a trial, so the deflated-Sharpe bar rises.
- **Weekly rotation means more trades than AT-01.** Costs ×2 is a real test here.
- **Correlated holdings.** The holdings are correlated crypto coins, so the trade count overstates independent evidence.
- **Rank exits are not stops.** Losers are cut only at a Sunday decision or by the 3-ATR stop, so a falling coin can be held up to a week.

### Result, in-sample (R-0028, 2026-12-09): FAIL on the neighbourhood gate. AT-04 is dead.

**The headline numbers are the best in-sample result so far:**

- 276 trades, **+0.721R** per trade (95% CI +0.20 to +1.41), PF 2.69.
- Placebo rank 100. Costs ×2 → +0.706R. p95 Monte Carlo drawdown 15.3%. Cross-feed pass.
- 3 of 5 years positive, and THETA is 39% of profit, just under the 40% cap. So Stage 1 passed.

**The neighbourhood gate failed.** With `exitRank` 8 instead of 10, expectancy falls to +0.342R, which is 47% of base against the 70% bar. The other 9 neighbours keep between 71% and 103%.

Under the plan, any fail ends AT-04. OOS and the sealed holdout were **not** run.

**Why it is fragile (descriptive, not used for tuning):** the result is a lottery.

| | Expectancy | Share of net R |
| --- | --- | --- |
| All 276 trades | +0.721R | 100% |
| Without the best trade (THETA, 2020-08 → 2021-04, +75.6R) | +0.449R | it alone made 38% |
| Without the best 3 | +0.303R | top 3 made 58% |
| Without the best 10 | +0.023R | top 10 made 97% |

| Year | Trades | Net R |
| --- | --- | --- |
| 2019 | 31 | +17.6R |
| 2020 | 59 | +14.6R |
| 2021 | 54 | +152.0R |
| 2022 | 63 | −13.1R |
| 2023 | 60 | −5.3R |

- The median trade is −0.26R.
- A tighter buffer (`exitRank` 8) sold THETA early in its run, and half the edge went with it.
- What the in-sample window shows is that the strategy caught the 2020–21 altcoin season. It does not show that the edge repeats.

**Lessons:**

1. **Every positive strategy so far is a bet on the 2020–21 altcoin season.** That includes AT-01, AT-01B, AT-03, AT-04 and BASE-3. In each, a handful of 2020–21 trades carry the result. Five years of daily crypto data contain one such season, so no gate can tell a repeatable edge from one lucky regime. That is the core limit of this research.
2. The neighbourhood gate did its job: it caught a result that hinged on one parameter through one trade.
3. As pre-registered: no OOS run, no sealed run, and no AT-04B.

The leaderboard now has a **Full IS validation** column, so a Stage-1 pass with a failed robustness gate, like AT-04, cannot read as a pass.

---

## AT-05: time-series momentum, weekly (from the literature)

**Status:** pre-registered 2026-12-09 as [`specs/AT-05@binance-top30-pit.json`](specs/AT-05@binance-top30-pit.json), before any AT-05 run. It is a new trial.

**Origin:** web research on existing bots and published studies ([`sources/external-bots-and-literature.md`](sources/external-bots-and-literature.md)). Time-series momentum has the strongest peer-reviewed evidence of any directional crypto strategy (Liu & Tsyvinski, RFS 2021; Liu, Tsyvinski & Wu; Han, Kang & Ryu). The same studies call cross-sectional momentum weak, which matches AT-04.

### Rules (daily bars, decided weekly, long only)

- **Decision day:** every Sunday (UTC). The decision is made at the Sunday close, and orders fill at the Monday open.
- **Buy:** the coin's own 28-day return is positive.
- **Sell (Sundays):** the 28-day return is zero or negative.
- **Stop:** a fixed 3 × ATR(20) below the signal close (no trail), against a collapse between Sundays.
- **No ranking:** each coin is judged against its own history only. When more coins qualify than there are slots, the engine's random slot order decides which get one.
- **Engine:** 10 position slots, 1% risk, standard costs, the 100% notional cap.

28 days (4 weeks) sits inside the 1–4 week horizon the studies report. It was set before any run, not fitted, and the neighbourhood check moves it to 22 and 34.

### Hypothesis

On `binance-top30-pit` daily, AT-05 passes the plan §3 in-sample gates, the same as every strategy:

- ≥ 200 trades, ≥ +0.10R per trade net, PF ≥ 1.25;
- ≥ 3 of 5 years positive, and no coin above 40% of profit;
- beats placebo, and survives the neighbourhood and cost checks.

### Validation plan, fixed before the run

Each step must pass for the next to run. Any fail ends AT-05, with no tuned AT-05B.

1. **In-sample, 2019–2023.**
2. **Out-of-sample, 2024-01 → 2025-06, once.** Disclosure: I know it was a BTC-led market with weak altcoins, so a pass is required but somewhat weaker evidence.
3. **Sealed holdout, 2025-06-01 → the last closed daily bar, once (`--unseal`).** Disclosure: I saw the October–December 2026 crash; momentum exits in such a crash. About the last 10% of this window is partly seen.
4. **Forward paper trading** on MEXC majors, if steps 1–3 pass.

### Caveats written before the run

- **Expected weak point.** Our lesson from AT-04 is that every positive result so far rides the 2020–21 altcoin season. The literature also says time-series momentum is concentrated in bull markets. So this may show the same lottery shape.
  - The top-3 share and the per-year table will be reported whatever the verdict.
- **Gross returns in papers are not net returns.** The published returns are gross, before costs. Weekly turnover on 30 coins costs real money, and the run includes our standard costs.
- **Correlated holdings.** Holdings are correlated crypto coins, so the trade count overstates independent evidence.

### Result: in-sample PASS (R-0029), out-of-sample FAIL on the decay ratio (R-0030). Dead under the protocol, but the closest yet.

**In-sample, 2019–2023: PASS, every gate.**

- 412 trades, +0.721R per trade (95% CI +0.39 to +1.11), PF 3.23.
- All 6 neighbours keep ≥ 70%. Costs ×2 → +0.703R. Placebo rank 100. Cross-feed pass.
- This is the highest leaderboard score so far (CI low end +0.39R).
- **Shape:** it is less of a lottery than AT-04, but still leans on 2021.
  - The best trade (BTC, 2020-10 → 2021-03, +43.7R) made 15% of net R, the top 3 made 31%, and the top 10 made 65%.
  - Without the top 10 it still makes +0.259R per trade. The median trade is −0.19R.

| Year (by exit) | Trades | Net R |
| --- | --- | --- |
| 2019 | 84 | +32.2R |
| 2020 | 66 | +36.4R |
| 2021 | 77 | +162.6R |
| 2022 | 96 | −24.6R |
| 2023 | 79 | +25.4R |

**Out-of-sample, 2024-01 → 2025-06, run once: FAIL.**

- 140 trades, **+0.181R** per trade, PF 1.50.
- **Both OOS years were positive:** 2024 made +16.8R and 2025 H1 made +8.4R.
- **Altcoins were positive too:** +23.6R over 129 trades, where AT-01B lost on altcoins.
- **Why it fails:** that is 25% of the in-sample expectancy, and the gate needs ≥ 50%. The OOS 95% CI (−0.08 to +0.52) also includes zero.

Under the plan, the sealed holdout was **not** run, and there is no AT-05B.

**What it means (descriptive):**

- **Real but much smaller.** This is the first strategy whose out-of-sample result is positive net of costs. The decay from +0.72R to +0.18R says most of the in-sample edge was the 2020–21 season. What is left is small and not statistically distinguishable from zero on 140 trades.
- **The actual drawdowns were 24.5% (IS) and 31.1% (OOS) of equity at 1% risk.** The Monte Carlo gate's p95 of 10.2% understates this, because it reshuffles trades as if they were independent. Here up to 10 correlated positions fall together.
  - This is a known limit of the Monte Carlo gate, and it should be read beside the real equity curve. Anyone trading this should expect drawdowns near 30%.
- **The literature was partly right.** Time-series momentum beat our breakout and relative-strength designs out of sample, as the studies predict. It is still far from the gross returns they report.

**Forward paper:** AT-05 is the best candidate for a tracking paper bot, clearly marked as having failed the OOS ratio gate. It would be tracking only, not a validation claim. Starting the bot needs the user's go-ahead.

---

## Account-level check of every strategy against simple benchmarks (2026-12-09)

These are re-runs of registered rules: no new trial and no REGISTER row. The full tables are in [`PORTFOLIO.md`](PORTFOLIO.md) (in-sample) and [`PORTFOLIO-OOS.md`](PORTFOLIO-OOS.md) (out-of-sample, only strategies whose OOS validation had already run).

**The question:** does anything we built do better than simply holding BTC, or holding it while it is above its 200-day average?

| | Sharpe IS 2019–23 | Sharpe OOS 2024–25H1 | Bootstrap p95 DD (IS / OOS) |
| --- | --- | --- | --- |
| BTC buy and hold | 1.06 | 1.48 | (natural scale: max DD 76.6% / 28.1%) |
| BTC while above its 200-day average | 1.01 | 0.91 | (natural scale: max DD 64.4% / 32.0%) |
| Equal weight top-30, weekly | 0.75 | 0.15 | (natural scale: max DD 87.8% / 69.5%) |
| AT-05 time-series momentum | **1.16** | 0.44 | 61.0% / 65.4% |
| AT-04 relative strength | 1.10 | (no OOS run) | 48.8% / — |
| AT-01 regime breakout | 0.94 | (no OOS run) | 27.3% / — |
| AT-01B, 10 slots | 0.80 | −0.22 | 40.3% / 54.9% |
| AT-03, BTC filter | 0.77 | −0.23 | 39.3% / 55.2% |

**What it says:**

1. **Nothing has proven value over BTC.**
   - In-sample, AT-05 and AT-04 edge past BTC hold. But their α against BTC is not distinguishable from zero (t 1.5 and 1.4), and a Sharpe difference of 0.1 over 5 years is well inside the noise (standard error ≈ 0.45).
   - Out-of-sample, AT-05 did worse than both BTC benchmarks. Its α against the BTC trend rule was −0.9%/yr (t −0.0).
   - It did beat the equal-weight altcoin basket, but that basket lost 18.5% a year in that window.
2. **The registered sizing is far riskier than the old gate said.**
   - Ten slots at 1% risk with 3-ATR stops puts most of the account into correlated coins. AT-05's daily volatility is about 51% a year (IS), its β to BTC is 0.44, and its correlation is 0.59.
   - Resampling its daily returns in blocks gives a p95 drawdown of about 61–65%. The old trade reshuffle said 10.2%.
   - Under the new gate `2f`, AT-05 as registered would fail in-sample. That is a sizing problem as much as a signal problem.
3. **Long stretches underwater.** AT-05 spent 741 days below its previous peak in-sample (2021–23). Every 2019–23 strategy shows 700+ days.
4. **The simple trend rule is not a drawdown cure on its own.**
   - BTC above its 200-day average fell 64.4% from its April 2021 peak, through 2021 whipsaws, with costs. An independent script confirmed the figure.
   - It helped in 2022, not in 2021.

**Consequences for the work (from now on):**

- **New strategies** must beat the best benchmark's Sharpe in-sample (`7-baselines`) and keep the block-bootstrap p95 drawdown under 30% (`2f`). Both rules were committed before these results were seen.
- **Which paper bot to compare against.** Of everything run so far, the honest "bot" to beat is "hold BTC" or "hold BTC above its 200-day average". Any paper bot should be compared with them, not with zero.
- **Sizing** (a portfolio heat cap, fewer slots) can bring the drawdown in line, but cannot create the missing α.
- **Funding-rate carry** is the one documented family whose returns should not move with BTC, so a positive α there is plausible in principle. Testing it needs a new data download.

---

## AT-06: funding-rate carry, weekly (from the literature)

**Status:** pre-registered 2026-12-09 as [`specs/AT-06@binance-top30-pit.json`](specs/AT-06@binance-top30-pit.json), before any AT-06 run. It is a new trial.

**Why this one.** After AT-01..AT-05 and the [account-level check](PORTFOLIO.md), nothing directional beats holding BTC. Funding carry is the one documented edge that does not depend on direction ([`sources/external-bots-and-literature.md`](sources/external-bots-and-literature.md)).

### Rules (daily data, decided weekly, market-neutral)

- **What each position is:** buy the coin on spot and short its Binance perpetual at the same time, each leg 5% of the starting equity. The price moves cancel; the position collects funding while longs pay shorts.
- **Every Sunday close (Monday open fills):**
  - Exit a held coin when its funding over the last 14 days, annualised, is at or below 0%, or when funding stops.
  - Enter coins whose 14-day funding is above 10% a year, highest first, up to 10 coins.
- **Costs:** 0.1% on spot fills, 0.05% on perp fills, and 5 bps slippage on each of the four fills. Basis moves (the perp drifting away from spot) are in the P&L.
- **Conservative choices:** funding settled exactly at the entry and exit instants is not counted, idle cash earns nothing, and a perp liquidation is not modelled (days near it are reported).

### Gates (adapted from plan §3: no stops and no R here)

Every gate below is a hard pass/fail. Any fail ends AT-06, with no tuned AT-06B.

| Stage | Pass bar |
| --- | --- |
| In-sample 2020–2023 | ≥ 50 positions · annual net return > 0 · ≥ 3 of 4 years positive · no coin > 40% of net profit · ±20% neighbours keep ≥ 70% · positive at 2× costs · block-bootstrap p95 drawdown < 30% · beats the 95th percentile of random-coin carry on the same days · Sharpe above BTC hold, BTC above its 200-day average and equal-weight top-30 |
| Out-of-sample 2024-01 → 2025-06, once | annual net return > 0 and ≥ 50% of in-sample |
| Sealed 2025-06 → last complete month, once | same as OOS |

### Disclosures written before the run

- I have seen only data coverage, not funding levels or returns in our data.
- From the literature and news: carry was about 7% a year in 2019–24 (gross), very high in 2021, weak in 2022, about 3–5% in 2026. In-sample may lean on 2021, and the years and concentration gates are there for that.
- The funding archive starts 2020-01, so in-sample is four years (2020–2023).
- Expected size even if it passes: about half the capital sits in the book at most, so the account return is roughly half the funding yield. Low and steady, not fast.

### Result: in-sample FAIL on the placebo gate (R-0031). The registered sizing rule was flawed, so neither the pass nor the fail measures carry at the stated size.

**As registered** (`pnpm backtest carry --stage is`, spec committed in `eee5835`):

| Figure | Value |
| --- | --- |
| Annual return | +23.7% |
| Volatility | 3.8% |
| Sharpe | 6.30 |
| Max drawdown | 1.1% |
| Positions | 77 |

- **Gates:** it passed every gate except the placebo. It made $9,493, while random coins held over the same days made a median of $10,801 (p95 $14,401). Verdict **FAIL**, recorded in REGISTER as R-0031.
- **By year:** 2020 +$1,534 · 2021 +$7,416 · 2022 +$37 · 2023 +$506. Funding brought in $9,719, basis −$85, and fees −$141.

**The flaw (found by checking the result before believing it).**

- **What the rule said.** Each position fixed its quantity at entry ("no re-hedging while held") and could stay open for as long as funding stayed positive.
- **What happened.** ETH was entered on 2020-01-20 and held 749 days while its price rose 18.8×.
  - Its notional grew from $500 to about $9,400, and funding scaled with it: $2,856 from one position.
  - At the spec's 1× margin, the short would have been liquidated long before. The report flagged 2,104 position-days at ≥ 1.8× the entry price, 563 of them from ETH alone.
- **What it breaks.** The hypothesis says "5% of starting equity per leg, fixed size", but the rule as written let size drift with price:
  - The return and Sharpe mostly measure ETH's and the altcoins' price rise multiplying the funding, not carry at 5% per leg.
  - The placebo fails for the same reason: random coins that rose more earned more.
  - Liquidation was only reported, not gated. That was a second spec error.

**Under the protocol:**

- AT-06 stays FAIL, and there is no AT-06B tuned toward the bar.
- A corrected version would be a new, separately registered trial, with this result disclosed. The correction is to resize both legs back to 5% every Monday (with costs), which keeps the size fixed and the 1× short far from liquidation.
- Whether to run it is the user's decision, because its designer has now seen AT-06's in-sample results.

---

## AT-07: funding-rate carry with weekly resizing (AT-06 with the sizing flaw fixed)

**Status:** pre-registered 2026-12-09 as [`specs/AT-07@binance-top30-pit.json`](specs/AT-07@binance-top30-pit.json), before any AT-07 run. It is a new trial. The user approved it after AT-06's in-sample result was reported.

**What changes from AT-06.** Only two things; the signal, thresholds, lookback, slots, size, costs, windows and gates are unchanged.

- **Weekly resize:** every Monday open, both legs of each held position are traded back to 5% of the starting equity, with fees and slippage on the traded amount. The size stays fixed, so the result measures carry, not price drift.
- **Liquidation gate:** fails at every stage. A position-day counts as liquidated when the perp high reaches 1.8× its last entry or resize price, which is near where a 1× short is liquidated. Any such day fails the run.

**Seen before registering (from AT-06, same data and window):**

- Net +$9,493, almost all of it from drifting size.
- By year: 2020 +$1,534 · 2021 +$7,416 · 2022 +$37 · 2023 +$506.
- The top coins rose a lot while held.
- So 2021 dominates, and 2022–2023 were weak. That is why the years and concentration gates are the likely hard ones.

**Expected before the run:** roughly 3–6% a year on the account. A FAIL is a real possibility, and if it fails there is no AT-07B.

### Result: in-sample FAIL on the liquidation gate (R-0032). Every other gate passed.

`pnpm backtest carry --id AT-07 --stage is` (spec committed in `10e9486`):

| Figure | Value |
| --- | --- |
| Annual return | +8.9% |
| Volatility | 1.3% |
| Sharpe | 6.60 |
| Max drawdown | 0.7% |
| Bootstrap p95 drawdown | 0.9% |
| Positions | 77 |

- **Money:** funding +$3,996, basis −$108, fees, slippage and resizes −$327 (resizes alone $216), net +$3,561 on $10,000.
- **By year:** 2020 +$1,111 · 2021 +$2,013 · 2022 +$14 · 2023 +$423.
- **Gates passed:**
  - concentration: top coin ETH, $363, 10%;
  - neighbourhood: +6.9% to +10.8%;
  - costs ×2: +7.9%;
  - placebo: $3,561 vs random-coin carry median $3,133, p95 $3,450;
  - baselines: alpha +9.0%/yr, t 7.2, beta 0.
- **Failed: C5-liquidation.** It counted 28 position-days on 11 positions where the perp traded at ≥ 1.8× its last weekly reference price. All were checked against spot and all are real pumps, not data errors:
  - ETC in May 2021, up to 4.0×;
  - DOGE in Oct 2022, 2.5×;
  - DASH in Feb 2021, 2.5×;
  - ALGO, ZEC, EOS, CHZ, HIFI and others at 1.8×–2.2×.
  - Most were above 2×, so a looser threshold would not change the verdict. A 1× isolated short on these coins would have been liquidated about 11 times in four years.

**What this says, honestly:**

- **Verdict:** AT-07 is FAIL, and that is final; there is no AT-07B.
- **The sizing fix worked.** The return fell from AT-06's drift-inflated +23.7% to +8.9%, close to the literature's ~7% gross.
- **The carry income looks real in-sample.** But the placebo margin is thin: most of the gain comes from holding carry at all (the random-coin median is $3,133), and coin selection adds about $430 over four years.
- **The weak part is the hedge structure.** A short held with only its own 1× margin does not survive altcoin pumps. Weekly resizing is too slow for a coin that doubles within a week, and ETC rose 1.9× in a single day (2021-05-06).
- **Sharpe 6.6 overstates safety.** Funding accrues almost every day, so daily volatility is tiny. The real risks are tail events (liquidation, exchange failure) that daily Sharpe does not see.
- **Recent years are weak:** 2022 +$14 and 2023 +$423 on $10,000.
- **The in-sample window is now fully seen** for this signal and these coins. Any further carry trial on this signal can only be judged honestly on the untouched OOS (2024-01 → 2025-06) and sealed (2025-06 →) windows.

---

## AT-08: funding-rate carry with a pump-proof hedge (the last carry trial)

**Status:** pre-registered 2026-12-09 as [`specs/AT-08@binance-top30-pit.json`](specs/AT-08@binance-top30-pit.json), before any AT-08 run. It is a new trial, approved by the user on the condition that it is **judged on out-of-sample and sealed only**.

**What changes from AT-07.**

- **Size:** 3.33% per leg, with the short posting margin of 2× its notional. A position ties up 10%, so 10 positions use 100%. A 2× margin moves the short's liquidation to about 2.86× its reference price; the gate uses 2.8×.
- **Faster resize:** besides every Monday, both legs are resized at the next open after any daily close where the perp is at or above 1.5× its last entry or resize price.
- **Unchanged:** the signal, thresholds, lookback, slots, costs and windows are the same as AT-06 and AT-07.

**Why in-sample is not evidence here.**

- AT-06 and AT-07 showed every in-sample figure: per year, the placebo margin, and the liquidation list.
- The 1.5× trigger and the 2× margin were chosen with that list in view.
- So in-sample is only a necessary check (any fail ends AT-08), and I expect it to pass narrowly at roughly 5–6% a year.

**Where the evidence must come from.** Out-of-sample, 2024-01 → 2025-06, run once, then sealed, 2025-06 → 2026-12, run once.

- Neither window has been run for any carry strategy; only its dates were checked.
- Both are gated more strictly than AT-06 and AT-07: annual > 0 and ≥ 50% of in-sample, no liquidation, positive at 2× costs, above the placebo's 95th percentile, and a Sharpe above the BTC benchmarks.

**If any step fails, carry on this signal is closed (no AT-08B).**

### Result: in-sample pass, out-of-sample pass, **sealed FAIL** (R-0033 to R-0035). Carry on this signal is closed.

| Stage (window) | Annual | Sharpe | Positions | Placebo (strategy vs p95) | Verdict |
| --- | --- | --- | --- | --- | --- |
| In-sample 2020–2023, seen before, not evidence | +5.82% | 6.67 | 77 | $2,329 vs $2,247 | PASS-IS (R-0033) |
| Out-of-sample 2024-01 → 2025-06, run once | +3.30% (57% of IS) | 5.90 | 19 | $468 vs $445 | PASS-OOS (R-0034) |
| Sealed 2025-06 → 2026-12, run once with `--unseal` | **+0.70% (12% of IS)** | 3.23 | 22 | $105 vs $29 | **FAIL (R-0035)**: below 50% of IS |

- **No liquidation at any stage.** The 2× margin and the 1.5× trigger did what they were for.
- **Out-of-sample came almost entirely from 2024:** +$454, against +$14 in the first five months of 2025, which had no new entries.
- **Sealed:**
  - funding +$161, net +$105 on $10,000 over 18 months;
  - only 5 of 10 slots used on average, because few coins paid more than 10% a year;
  - BTC lost money in this window (Sharpe −0.70), so beating it was easy.

**What this says, honestly:**

- **The carry is real but has shrunk to almost nothing.** The account return went from +5.8% (2020–23, mostly 2020–21) to +3.3% (2024) to +0.7% (mid-2025 to 2026). This matches the published decline of funding carry as more capital arbitrages it.
- **The selection signal still works relative to random coins:** in the sealed window, random-coin carry lost money (median −$31) while the strategy made $105. But the absolute premium is too small to matter.
- **+0.7% a year is below what idle stablecoins or T-bills pay,** so it is not worth paper trading even as a low-risk sleeve.
- **Under the pre-registration,** AT-08 is FAIL, and this was the last carry trial on this signal. Carry is closed.

## AT-09

**Time-series momentum ensemble, weekly (literature).** Spec: [`specs/AT-09@binance-top30-pit.json`](specs/AT-09@binance-top30-pit.json), registered 2026-12-09.

- **Rules:** every Sunday close, score each coin by the mean of sign(own return) over 7, 14, 28 and 56 days. Buy at the Monday open when the score is above 0; sell after a Sunday score of 0 or below. Fixed stop 3 × ATR(20) below the signal close. 10 slots on binance-top30-pit.
- **Why:** the literature puts crypto momentum at 1–8 weeks. AT-05 bet on one lookback (28 days) and failed its OOS ratio (R-0030); a vote over the range removes that bet. Partly motivated by that failure, so not independent of AT-05.
- **Judged on forward paper data** in ARENA-02 ([FORWARD-ARENA.md](FORWARD-ARENA.md#arena-02)). In-sample is a sanity check only: no ruin, ≥ 30 trades, expectancy > 0R.

## AT-10

**AT-09 on BTC + ETH only.** Spec: [`specs/AT-10.json`](specs/AT-10.json), registered 2026-12-09. Rules and parameters identical to AT-09; BTCUSDT and ETHUSDT on Binance with 2 slots, where the momentum evidence is strongest and liquidity is deepest. Same ARENA-02 protocol.
