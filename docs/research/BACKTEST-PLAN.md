# Backtest & bot plan

How we turn the strategy library ([`STRATEGY-CATALOG.md`](STRATEGY-CATALOG.md)) into tested, trustworthy bots inside Alertrade. The lessons come from the Thanos AI thread ([`thanos-ai-post-analysis.md`](thanos-ai-post-analysis.md)), especially its validation process and the honest failure stories in its comments.

> **Rule zero:** every strategy is assumed to be **false** until it passes every stage below. Most won't, and that's the system working.

---

## 1. Scope and open decisions

| Decision       | Recommendation                                                                                          | Why                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------- |
| Market         | **Crypto on MEXC spot first** (what Alertrade already reads), with Binance public data as a second feed | Free, long OHLCV history; no broker spread games; reuses all of `packages/core` |
| Shorts         | Backtest short signals, but **don't run them live** until we add futures                                | MEXC spot can't short; many book setups are two-sided                           |
| Sizing         | **Fixed fractional risk:** `size = equity × risk% /                                                     | entry − stop                                                                    | `   | The journal's "0.5% margin" rule doesn't control risk; see `sources/team-journal-and-checklist.md` |
| Reporting unit | **R-multiples** (1R = the planned loss), plus % on a fixed (non-compounding) account                    | Avoids the £1k → £53M compounding illusion; makes strategies comparable         |
| Timeframes     | 15m, 1H, 4H, 1D (whatever each card declares)                                                           | Matches what the sources teach and what Alertrade charts                        |

## 2. Architecture

A new package next to the existing ones:

```
packages/
  core/       existing: structure, zones, FVG, OB, ATR, RSI, divergence, volume…
  backtest/   NEW: @alertrade/backtest
    data/         candle store + downloaders (MEXC, Binance) + gap checker
    indicators/   EMA, SMA, Stochastic, MACD, Bollinger, Heikin Ashi (→ later move to core)
    patterns/     candlestick pattern detector (definitions from candlestick-bible.md)
    engine/       bar loop, order/fill simulator, portfolio & risk rules
    strategies/   one file per catalog card (TEAM-01.ts, PA-03.ts, CB-07.ts …)
    validate/     IS/OOS, walk-forward, placebo, sensitivity, Monte Carlo, deflated Sharpe
    report/       metrics → report.json + report.md
    cli.ts        pnpm backtest …
specs/        one JSON spec per pre-registered test (committed BEFORE running)
results/      run outputs (gitignored except summaries)
```

### 2.1 Data

- **Downloader:** MEXC `/api/v3/klines` with `startTime`/`endTime` paging (today's `fetchKlines` only takes `limit`, so it needs a history variant). **Binance** monthly kline archives (`data.binance.vision`) for deep history and as the second feed.
- **Store:** `data/candles/{exchange}/{symbol}/{interval}/{yyyy-mm}.json` (gitignored), with a manifest of first/last bar.
- **Gap checker, which fails the run:** missing bars, duplicate timestamps, zero-volume streaks, out-of-order bars, history shorter than requested. (Thanos's lesson: a tester with short history happily prints a full-looking report.)
- **Survivorship bias:** today's symbol list excludes delisted coins. Use a **fixed basket of long-lived majors** (BTC, ETH, SOL, BNB, XRP, ADA, DOGE, LINK, AVAX, LTC) for research, and treat results on "today's top movers" as biased.

### 2.2 Engine (bar-by-bar, point-in-time)

1. For each closed bar `t`, the strategy sees **only bars `≤ t`**. Higher-timeframe data is passed as **closed HTF bars only** (the classic lookahead bug is reading the still-forming 4H candle from a 1H loop).
2. The strategy returns `null` or a signal: `{side, entry: market|stop|limit, price, stop, target, expiry}`.
3. The fill simulator works on bar `t+1…` OHLC:
   - market → next bar open + slippage
   - stop/limit → filled if the bar trades through the price (gaps fill at the open, not the price)
   - **if stop and target are both inside one bar, assume the stop hit first** (pessimistic)
   - fees per side (configurable; default **0.1% taker** as a conservative placeholder until we confirm the current MEXC fee schedule), slippage in bps (higher on stop exits)
4. Risk layer:
   - risk % per trade
   - max concurrent positions (per strategy and in total)
   - **daily circuit breaker: 3 losing trades in a UTC day → flat for the rest of the day** (the team's rule)
   - no re-entry on the same symbol for N bars after a loss (the "no revenge" rule)
   - optional news pause using Alertrade's existing news-risk guard
5. **Deterministic:** same spec + same data → byte-identical trade list. Golden trade lists are checked into tests (Thanos-style parity).

### 2.3 Metrics (always reported together)

Trades · win rate · avg win/avg loss in R · payoff ratio · **expectancy (R, net of costs)** · profit factor (in R) · max drawdown (R and %) · longest losing streak · worst 20-trade window · Sharpe & Sortino (daily) · exposure % · per-year and per-month tables · per-symbol table · long vs short split.

**Never** a win rate on its own (see the "75% win rate" claims in the thread).

## 3. Validation protocol — the gates

Data split (fixed, written down once):

| Segment             | Dates                   | Use                                                                           |
| ------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| In-sample (IS)      | 2019-01-01 → 2023-12-31 | develop and tune (covers the 2020 crash, 2021 bull, 2022 bear, 2023 recovery) |
| Out-of-sample (OOS) | 2024-01-01 → 2025-05-31 | validate, no tuning                                                           |
| **Sealed holdout**  | 2025-06-01 → today      | touched **once** per strategy, at the end                                     |
| Forward             | live, from go-live      | paper trading in Alertrade                                                    |

Book strategies have one natural advantage: their rules were written years ago on other markets, so on crypto data they're effectively **pre-registered**. Don't throw that away by tuning them heavily.

| Stage                 | Test                                                                                                                              | Pass bar (defaults; written into the spec before running)                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **0. Pre-register**   | spec JSON committed: hypothesis, rules, params, basket, timeframe, pass bars                                                      | committed **before** the first run                                                                                                                                       |
| **1. IS backtest**    | basket, costs on                                                                                                                  | ≥ 200 trades pooled · expectancy ≥ **+0.10R** net · PF(R) ≥ 1.25 · ≥ 3 of 5 years positive · no single symbol > 40% of profit                                            |
| **2. Robustness**     | ±20% on every parameter · costs × 2 · direction ablation (long-only / short-only) · Monte Carlo reshuffle of trade order (1,000×) · block bootstrap of daily account returns (2,000×, mean block 20 days; added 2026-12-09) | neighbourhood keeps ≥ 70% of expectancy (a plateau, not a spike) · still positive at 2× costs · 95th-percentile Monte Carlo drawdown is survivable at the planned risk % · block-bootstrap p95 max drawdown < 30% |
| **3. Placebo**        | 1,000 random-entry runs with the same trade count, holding time and side mix                                                      | strategy beats the **95th percentile** of placebo expectancy                                                                                                             |
| **4. OOS**            | 2024-01 → 2025-05, frozen params                                                                                                  | expectancy > 0 and ≥ 50% of IS · PF(R) ≥ 1.1                                                                                                                             |
| **5. Cross-feed**     | rerun on Binance candles                                                                                                          | same sign and roughly the same size of expectancy                                                                                                                        |
| **6. Sealed holdout** | one shot, logged in the register                                                                                                  | pass/fail recorded; **no re-tuning afterwards**. If it fails, the strategy is retired (or re-enters as a _new_, renamed hypothesis)                                      |
| **7. Portfolio**      | combine survivors; correlation matrix; deflated Sharpe using the total trial count from the register                              | combined drawdown below the sum of the parts; no pair of strategies with correlation > 0.6 at full size                                                                  |
| **8. Forward paper**  | Alertrade paper trading, live data                                                                                                | ≥ 60 days **and** ≥ 50 trades, results inside the backtest's expected range                                                                                              |
| 9. Real money         | —                                                                                                                                 | **Team decision, out of scope for this plan**                                                                                                                            |

Every run (pass or fail) is appended to `docs/research/REGISTER.md`: date, spec, data hash, result, verdict. That count of trials is what deflated Sharpe needs.

## 4. Baselines every strategy must beat

1. **Random entry** with the same frequency, holding time and stop/target (the placebo).
2. **Buy & hold** the same coin (for long-only strategies, over the same exposure time).
3. **A plain EMA 50/200 trend filter**, long when above and flat when below. If a complicated setup can't beat this, the complexity isn't earning its keep (one commenter's "you're overcomplicating it" point).

**Implemented 2026-12-09 as gate `7-baselines`.** Until then, nothing checked baselines 2 and 3. The rule was fixed before any account-level result had been seen:

- **What is measured:** the account's Sharpe over the stage window, from daily fixed-size returns ×√365.
- **What it must beat:** the highest Sharpe among these benchmarks over the same window, with the same fees, slippage and next-open fills:
  - BTC buy-and-hold;
  - BTC held while above its 200-day average (the trend filter, on a 200-day simple average);
  - equal weight of the universe's members, rebalanced weekly (universe runs only).
- **When it gates:** in-sample only. Out-of-sample and sealed runs report it.
- **What else is reported:** the benchmarks scaled to the strategy's volatility, and α/β against each with Newey–West t-statistics. The command `pnpm backtest portfolio` shows all of it for every registered strategy.
- Strategies validated before this date are not re-labelled. The portfolio report shows what the gate would have said.

## 5. Build phases

| Phase                          | Deliverable                                                                                | Done when                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| **P0 — Research**              | this folder: source extractions, catalog, plan                                             | ✅                                                                                        |
| **P1 — Data**                  | MEXC + Binance downloaders, candle store, gap checker                                      | 5 years of 1H data for the 10-coin basket stored and verified gap-free (or gaps reported) |
| **P2 — Engine**                | bar loop, fill simulator, risk layer, metrics, golden-trade tests                          | a hand-computed toy strategy produces exactly the expected trades and P&L                 |
| **P3 — Indicators & patterns** | EMA/SMA/Stoch/MACD/BB/Heikin Ashi + candlestick detector, unit-tested against known values | every pattern in `candlestick-bible.md` has a passing test case                           |
| **P4 — First strategies**      | TEAM-01 + the top of the test queue in the catalog + 3 baselines                           | Stage 1 reports for each                                                                  |
| **P5 — Validation suite**      | sensitivity grid, placebo, Monte Carlo, walk-forward, deflated Sharpe, cross-feed          | the full gate report generated by one command                                             |
| **P6 — UI**                    | `/backtests` page in Alertrade: register, reports, equity curves                           | the team can browse results without the CLI                                               |
| **P7 — Forward test**          | survivors auto-create paper plans via the existing paper-trading module                    | the first strategy enters Stage 8                                                         |

## 6. How we use Claude for this (lessons from the thread)

- **One hub session** holds the plan; heavy reading and building go to sub-sessions or subagents, each with a written brief and a short status file.
- **Backtests cost zero tokens.** Claude writes specs and code and reads reports; the CLI does the computing.
- **Make Claude prove things:** every claim of "it passes" comes with the report path and the numbers.
- **Every lesson becomes a rule once**, in a file (memory or docs), so it doesn't need repeating.
- **One writer per area:** two agents never edit the same files at the same time.

## 7. Known risks

- **Spot-only:** half the book setups are shorts; until futures exist they're research-only.
- **Survivorship and listing bias** in the coin universe (see 2.1).
- **Regime dependence:** crypto 2019–2025 includes huge trends; report per-year results and long/short splits so a bull-market artifact can't hide.
- **Cost realism:** small coins have wide spreads and thin books. Restrict live trading to liquid pairs (24h volume filter).
- **Our own bias:** we'll _want_ TEAM-01 to work. That's why its pass bars are written down before the first run.
