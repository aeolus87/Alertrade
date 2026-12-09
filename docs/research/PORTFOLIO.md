# Account-level view, in-sample (2019-01-01 → 2024-01-01)

Generated 2026-12-09T07:42:13.180Z by `pnpm backtest portfolio`. Re-runs of registered rules; not a new trial, no REGISTER row.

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
| BTC buy and hold | +62.6% | 68% | 1.06 | 76.6% | 100% | 2 |
| BTC while above its 200-day average | +45.4% | 49% | 1.01 | 64.4% | 56% | 34 |
| Equal weight of binance-top30-pit members, rebalanced weekly | +28.9% | 88% | 0.75 | 87.8% | 100% | 261 |

## Strategies (account level)

| Strategy | Trades | R/trade | Annual | Vol | Sharpe | Max DD | Bootstrap p95 DD | Calmar | Longest underwater | Beats best benchmark Sharpe? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AT-05 | 412 | +0.72 | +59.4% | 51.1% | 1.16 | 24.5% | 61.0% | 2.42 | 741 d | yes (1.06) |
| AT-04 | 276 | +0.72 | +39.8% | 36.3% | 1.10 | 25.1% | 48.8% | 1.58 | 728 d | yes (1.06) |
| AT-01 | 171 | +0.49 | +16.9% | 18.0% | 0.94 | 14.8% | 27.3% | 1.14 | 846 d | no (1.06) |
| AT-01B | 257 | +0.42 | +21.5% | 26.8% | 0.80 | 19.3% | 40.3% | 1.12 | 846 d | no (1.06) |
| AT-03 | 238 | +0.43 | +20.3% | 26.3% | 0.77 | 18.8% | 39.3% | 1.08 | 846 d | no (1.06) |
| PA-14 | 186 | +0.23 | +8.5% | 14.6% | 0.59 | 19.7% | 38.1% | 0.43 | 970 d | no (1.06) |
| F1-LEVEL-PULLBACK | 251 | +0.10 | +5.3% | 14.1% | 0.37 | 21.8% | 48.9% | 0.24 | 783 d | no (1.06) |
| BASE-3 | 92 | +1.19 | +21.9% | 64.0% | 0.34 | 43.4% | 100% (ruined) | 0.50 | 964 d | no (1.06) |
| F5-BREAKOUT-RETEST | 346 | +0.09 | +6.4% | 18.9% | 0.34 | 33.7% | 56.5% | 0.19 | 783 d | no (1.06) |
| F6-COMPRESSION-BO | 187 | +0.10 | +3.8% | 11.8% | 0.32 | 14.2% | 37.3% | 0.27 | 417 d | no (1.06) |
| F9-MTF | 1664 | +0.01 | +2.8% | 15.1% | 0.18 | 30.6% | 59.6% | 0.09 | 690 d | no (1.06) |
| F7-FRESH-ZONE | 25 | +0.07 | +0.3% | 3.4% | 0.10 | 6.4% | 15.7% | 0.05 | 483 d | no (1.06) |
| F4-FALSE-BREAKOUT | 490 | +0.02 | +1.5% | 21.2% | 0.07 | 46.3% | 88.3% | 0.03 | 703 d | no (1.06) |
| F3-RANGE-REVERSAL | 66 | -0.04 | -0.2% | 9.0% | -0.02 | 16.1% | 39.0% | -0.01 | 745 d | no (1.06) |
| AT-02 | 195 | -0.05 | -2.1% | 14.3% | -0.14 | 37.2% | 66.2% | -0.06 | 1389 d | no (1.06) |
| CB-02 | 85 | -0.10 | -1.6% | 9.6% | -0.17 | 19.7% | 39.4% | -0.08 | 1052 d | no (1.06) |
| F10-COUNTER-TREND | 104 | -0.14 | -2.9% | 3.3% | -0.87 | 15.7% | 26.8% | -0.19 | 1725 d | no (1.06) |
| PA-10 | 149 | -0.19 | -5.7% | 5.8% | -0.97 | 38.4% | 54.1% | -0.15 | 1637 d | no (1.06) |
| PA-13 | 2954 | -0.20 | -71.6% | 61.9% | -1.16 | 100% (ruined) | 100% (ruined) | -0.72 | 1820 d | no (1.06) |
| TEAM-01 | 1975 | -0.39 | -67.6% | 33.0% | -2.05 | 100% (ruined) | 100% (ruined) | -0.68 | 1819 d | no (1.06) |
| F8-VOLUME-SIGNAL | 4826 | -0.19 | -103.1% | 38.0% | -2.71 | 100% (ruined) | 100% (ruined) | -1.03 | 1824 d | no (1.06) |
| CR-02 | 6774 | -1.79 | -432.6% | 11.3% | -38.45 | 100% (ruined) | 100% (ruined) | -4.33 | 1826 d | no (1.06) |

## Against each benchmark

| Strategy | btc-hold: same-vol annual / DD | btc-sma200: same-vol annual / DD | universe-equal-weight: same-vol annual / DD | α vs btc-hold | α vs btc-sma200 | α vs universe-equal-weight | β vs BTC | corr BTC |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AT-05 | +54.3% / 27.1% | +51.7% / 31.7% | +38.2% / 34.8% | +27.3% (t 1.5) | +26.8% (t 1.5) | +33.1% (t 2.1) | 0.444 | 0.59 |
| AT-04 | +38.5% / 22.5% | +36.7% / 26.5% | +27.1% / 27.8% | +18.5% (t 1.4) | +19.3% (t 1.4) | +22.1% (t 1.9) | 0.294 | 0.55 |
| AT-01 | +19.2% / 16.3% | +18.2% / 17.2% | +13.5% / 17.7% | +9.7% (t 1.4) | +8.0% (t 1.2) | +10.5% (t 1.6) | 0.100 | 0.38 |
| AT-01B | +28.5% / 19.5% | +27.2% / 22.1% | +20.1% / 22.4% | +10.9% (t 1.0) | +8.3% (t 0.8) | +11.7% (t 1.2) | 0.147 | 0.37 |
| AT-03 | +27.9% / 19.3% | +26.6% / 21.9% | +19.6% / 22.0% | +10.3% (t 1.0) | +7.3% (t 0.7) | +11.0% (t 1.1) | 0.138 | 0.36 |
| PA-14 | +15.5% / 14.5% | +14.7% / 15.3% | +10.9% / 15.7% | +3.4% (t 0.5) | +1.9% (t 0.3) | +3.9% (t 0.6) | 0.071 | 0.33 |
| F1-LEVEL-PULLBACK | +15.0% / 14.3% | +14.3% / 15.1% | +10.5% / 15.4% | +3.2% (t 0.5) | +1.7% (t 0.3) | +3.4% (t 0.5) | 0.029 | 0.14 |
| BASE-3 | +68.1% / 30.1% | +64.8% / 35.0% | +47.8% / 39.8% | -16.5% (t -0.6) | -13.6% (t -0.6) | -9.8% (t -0.4) | 0.532 | 0.56 |
| F5-BREAKOUT-RETEST | +20.1% / 16.7% | +19.1% / 17.6% | +14.1% / 18.1% | +5.9% (t 0.6) | +3.0% (t 0.3) | +5.6% (t 0.6) | 0.007 | 0.02 |
| F6-COMPRESSION-BO | +12.6% / 12.9% | +12.0% / 13.6% | +8.8% / 13.7% | +3.8% (t 0.7) | +2.8% (t 0.5) | +3.8% (t 0.7) | -0.000 | -0.00 |
| F9-MTF | +16.0% / 14.8% | +15.2% / 15.6% | +11.3% / 16.0% | -3.8% (t -0.6) | -1.9% (t -0.3) | -2.2% (t -0.4) | 0.091 | 0.41 |
| F7-FRESH-ZONE | +3.6% / 5.2% | +3.5% / 5.5% | +2.6% / 5.3% | +0.3% (t 0.2) | +0.1% (t 0.1) | +0.2% (t 0.1) | 0.001 | 0.03 |
| F4-FALSE-BREAKOUT | +22.5% / 17.6% | +21.5% / 19.0% | +15.8% / 19.3% | -2.6% (t -0.3) | -3.3% (t -0.3) | -1.4% (t -0.1) | 0.057 | 0.18 |
| F3-RANGE-REVERSAL | +9.5% / 10.8% | +9.1% / 11.4% | +6.7% / 11.4% | -0.1% (t -0.0) | +0.2% (t 0.0) | -0.3% (t -0.1) | -0.000 | -0.00 |
| AT-02 | +15.2% / 14.4% | +14.5% / 15.2% | +10.7% / 15.5% | +6.5% (t 1.2) | +0.7% (t 0.1) | +4.7% (t 1.0) | -0.118 | -0.56 |
| CB-02 | +10.2% / 11.3% | +9.7% / 11.9% | +7.2% / 11.9% | -2.9% (t -0.7) | -3.5% (t -0.9) | -2.2% (t -0.5) | 0.018 | 0.13 |
| F10-COUNTER-TREND | +3.6% / 5.1% | +3.4% / 5.3% | +2.5% / 5.2% | -2.7% (t -2.0) | -2.6% (t -2.0) | -2.7% (t -2.0) | -0.002 | -0.05 |
| PA-10 | +6.2% / 8.0% | +5.9% / 8.4% | +4.4% / 8.3% | -6.5% (t -2.4) | -6.9% (t -2.6) | -6.4% (t -2.4) | 0.012 | 0.14 |
| PA-13 | +65.8% / 29.6% | +62.6% / 34.5% | +46.3% / 39.0% | -64.3% (t -2.1) | -72.2% (t -2.4) | -66.1% (t -2.2) | -0.101 | -0.11 |
| TEAM-01 | +35.1% / 21.3% | +33.4% / 25.1% | +24.6% / 26.0% | -62.7% (t -4.5) | -67.0% (t -4.8) | -63.5% (t -4.6) | -0.068 | -0.14 |
| F8-VOLUME-SIGNAL | +40.4% / 23.1% | +38.4% / 27.2% | +28.4% / 28.7% | -102.8% (t -6.0) | -101.6% (t -5.9) | -103.5% (t -6.0) | -0.004 | -0.01 |
| CR-02 | +12.0% / 12.5% | +11.4% / 13.2% | +8.4% / 13.3% | -433.5% (t -77.8) | -433.1% (t -78.6) | -433.0% (t -78.1) | 0.012 | 0.07 |

## Not shown

- BASE-2: no pre-registered spec (not ranked until registered)
