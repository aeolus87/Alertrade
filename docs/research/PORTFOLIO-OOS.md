# Account-level view, out-of-sample (2024-01-01 → 2025-06-01)

Generated 2026-12-09T07:44:00.507Z by `pnpm backtest portfolio --stage oos`. Re-runs of registered rules; not a new trial, no REGISTER row.

**How to read it**

- Strategies are fixed-size accounts (1% risk per trade on the starting equity, no compounding): annual return is the mean daily return × 365, as % of the starting equity.
- Max DD is the real peak-to-trough drop of the whole account (open trades marked daily). Bootstrap p95 resamples the account’s daily returns in blocks (mean 20 days, 2000 paths, seed 42), so correlated losses on the same days stay together.
- Sharpe uses daily returns × √365, no risk-free rate. Benchmarks pay the same fees and slippage and fill at the next open.
- “Same-vol” scales a benchmark to the strategy’s volatility: with the same risk, what it would have earned and lost.
- α is the strategy’s return not explained by the benchmark (annual %, Newey–West t in brackets); |t| below 2 is indistinguishable from zero.
- “100% (ruined)”: the fixed-size account reached zero; the engine keeps trading the same size after that, so its annual return and Sharpe are not meaningful.

## Benchmarks (natural scale, compounded)

| Benchmark | CAGR | Vol | Sharpe | Max DD | In market | Fills |
| --- | --- | --- | --- | --- | --- | --- |
| BTC buy and hold | +89.1% | 52% | 1.48 | 28.1% | 100% | 2 |
| BTC while above its 200-day average | +36.5% | 45% | 0.91 | 32.0% | 79% | 22 |
| Equal weight of binance-top30-pit members, rebalanced weekly | -18.5% | 81% | 0.15 | 69.5% | 100% | 74 |

## Strategies (account level)

| Strategy | Trades | R/trade | Annual | Vol | Sharpe | Max DD | Bootstrap p95 DD | Calmar | Longest underwater | Beats best benchmark Sharpe? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AT-05 | 140 | +0.18 | +17.8% | 40.3% | 0.44 | 31.1% | 65.4% | 0.57 | 264 d | no (1.48) |
| AT-01B | 90 | -0.08 | -4.8% | 21.5% | -0.22 | 24.9% | 54.9% | -0.19 | 271 d | no (1.48) |
| AT-03 | 89 | -0.08 | -4.9% | 21.5% | -0.23 | 25.0% | 55.2% | -0.20 | 271 d | no (1.48) |

## Against each benchmark

| Strategy | btc-hold: same-vol annual / DD | btc-sma200: same-vol annual / DD | universe-equal-weight: same-vol annual / DD | α vs btc-hold | α vs btc-sma200 | α vs universe-equal-weight | β vs BTC | corr BTC |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AT-05 | +59.9% / 13.8% | +36.8% / 18.6% | +6.2% / 37.1% | -12.1% (t -0.4) | -0.9% (t -0.0) | +14.0% (t 0.6) | 0.388 | 0.50 |
| AT-01B | +32.0% / 8.6% | +19.6% / 12.4% | +3.3% / 22.8% | -19.9% (t -1.2) | -15.2% (t -0.9) | -6.4% (t -0.4) | 0.195 | 0.47 |
| AT-03 | +31.9% / 8.6% | +19.6% / 12.4% | +3.3% / 22.8% | -19.9% (t -1.2) | -15.3% (t -1.0) | -6.5% (t -0.4) | 0.194 | 0.47 |

## Not shown

- BASE-2: its out-of-sample validation has not run, so its OOS window stays unseen
- BASE-3: its out-of-sample validation has not run, so its OOS window stays unseen
- PA-14: its out-of-sample validation has not run, so its OOS window stays unseen
- PA-13: its out-of-sample validation has not run, so its OOS window stays unseen
- TEAM-01: its out-of-sample validation has not run, so its OOS window stays unseen
- CB-02: its out-of-sample validation has not run, so its OOS window stays unseen
- PA-10: its out-of-sample validation has not run, so its OOS window stays unseen
- CR-02: its out-of-sample validation has not run, so its OOS window stays unseen
- F1-LEVEL-PULLBACK: its out-of-sample validation has not run, so its OOS window stays unseen
- F7-FRESH-ZONE: its out-of-sample validation has not run, so its OOS window stays unseen
- F6-COMPRESSION-BO: its out-of-sample validation has not run, so its OOS window stays unseen
- F5-BREAKOUT-RETEST: its out-of-sample validation has not run, so its OOS window stays unseen
- F3-RANGE-REVERSAL: its out-of-sample validation has not run, so its OOS window stays unseen
- F4-FALSE-BREAKOUT: its out-of-sample validation has not run, so its OOS window stays unseen
- F8-VOLUME-SIGNAL: its out-of-sample validation has not run, so its OOS window stays unseen
- F9-MTF: its out-of-sample validation has not run, so its OOS window stays unseen
- F10-COUNTER-TREND: its out-of-sample validation has not run, so its OOS window stays unseen
- AT-01: its out-of-sample validation has not run, so its OOS window stays unseen
- AT-02: its out-of-sample validation has not run, so its OOS window stays unseen
- AT-04: its out-of-sample validation has not run, so its OOS window stays unseen
