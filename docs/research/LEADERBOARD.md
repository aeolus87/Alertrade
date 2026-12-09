# Strategy leaderboard

Generated 2026-12-09T06:28:39.970Z · in-sample window 2019-01-01 → 2024-01-01 (exclusive) · slot order random (seed 1), registered costs and risk per spec, non-compounding

**How to read it**

- Every strategy that has a pre-registered spec is re-run with exactly its registered parameters and costs. Nothing is tuned here, and a re-run is not a new trial.
- **Score = the low end of the 95% confidence interval of average R per trade.** That is the worst average the results are still consistent with. A strategy carried by a few lucky trades, or with too few trades to tell, ranks low even if its average looks high.
- **Positive half-years** counts the 6-month periods with net R above zero, out of 10. It answers "was it just a few good months?".
- **Top-3 trades share** is the share of net profit made by the three best trades. Near or above 100% means a lottery.
- **Market:** `top-30 PIT` is the survivorship-free universe (coins as they were each quarter, including later delisted ones). `majors ⚠` is 10 of today's surviving coins. That flatters results: on top-30, edges shrank by 60–70%.
- **Stage 1** is the pre-registered in-sample gate (≥ 200 trades, ≥ +0.10R, PF ≥ 1.25, ≥ 3 of 5 years positive, no coin > 40% of profit). Passing it is necessary, not sufficient: robustness, placebo, out-of-sample and the sealed period come after.
- **Full IS validation** is the latest complete in-sample validation: Stage 1 plus the robustness (neighbourhood, costs ×2, Monte Carlo), placebo and cross-feed gates. Stage 1 can pass while a robustness gate fails, and **a FAIL here is final** (the failed gates are listed). `—` means no in-sample validation was found. It shows the latest run, which may predate the latest engine revision (ENGINE-REVISIONS.md found no verdict changes).
- Ranking uses in-sample results only. The **OOS** column shows the one-time out-of-sample check (2024-01 → 2025-06), run only for strategies that passed Stage 1. **An OOS FAIL means the strategy is dead under the protocol**, however high it ranks in-sample. The sealed period (from 2025-06) is never shown here.

## Top 10

| # | Strategy | TF | Market | Trades | Win | Avg R | 95% CI (score = low end) | PF | Positive half-years | Top-3 trades share | Top coin | Long-side avg | Stage 1 | Full IS validation | OOS 2024-01 → 2025-06 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | AT-05 | 1d | top-30 PIT | 412 | 37% | +0.72R | [+0.39R, +1.10R] | 3.23 | 7/10 | 31% | BTC 24% | +0.72R | **pass** | **pass** | **FAIL** +0.18R / 140 |
| 2 | AT-04 | 1d | top-30 PIT | 276 | 36% | +0.72R | [+0.20R, +1.41R] | 2.69 | 6/10 | 58% | THETA 39% | +0.72R | **pass** | **FAIL** (neighbourhood) | not run (IS failed) |
| 3 | AT-01B | 1d | top-30 PIT | 257 | 42% | +0.42R | [+0.15R, +0.74R] | 2.03 | 7/10 | 39% | BNB 24% | +0.42R | **pass** | **pass** | **FAIL** -0.08R / 90 |
| 4 | AT-01 | 1d | top-30 PIT | 171 | 43% | +0.49R | [+0.15R, +0.93R] | 2.22 | 8/10 | 49% | BNB 28% | +0.49R | fail (1) | **FAIL** (Stage 1) | not run (IS failed) |
| 5 | AT-03 | 1d | top-30 PIT | 238 | 42% | +0.43R | [+0.15R, +0.76R] | 2.05 | 5/10 | 42% | BNB 23% | +0.43R | **pass** | **pass** | **FAIL** -0.08R / 89 |
| 6 | BASE-3 | 1d | top-30 PIT | 92 | 37% | +1.19R | [+0.02R, +2.82R] | 3.98 | 5/10 | 90% | ETH 51% | +1.19R | fail (2) | **FAIL** (Stage 1) | not run (IS failed) |
| 7 | F9-MTF | 1d | majors ⚠ | 1664 | 46% | +0.01R | [-0.02R, +0.04R] | 1.04 | 5/10 | 70% | AVAX 55% | +0.01R | fail (4) | **FAIL** (Stage 1, costs-x2, placebo, cross-feed) | not run (IS failed) |
| 8 | PA-14 | 1d | top-30 PIT | 186 | 33% | +0.23R | [-0.03R, +0.52R] | 1.46 | 4/10 | 58% | BNB 30% | +0.23R | fail (1) | **FAIL** (Stage 1, neighbourhood) | not run (IS failed) |
| 9 | F5-BREAKOUT-RETEST | 4h | majors ⚠ | 346 | 29% | +0.09R | [-0.09R, +0.28R] | 1.12 | 6/10 | 41% | BNB 81% | +0.35R | fail (3) | **FAIL** (Stage 1, neighbourhood, monte-carlo, cross-feed) | not run (IS failed) |
| 10 | F1-LEVEL-PULLBACK | 4h | majors ⚠ | 251 | 29% | +0.10R | [-0.13R, +0.31R] | 1.13 | 5/10 | 48% | BNB 56% | +0.33R | fail (4) | **FAIL** (Stage 1, neighbourhood, cross-feed) | not run (IS failed) |

## Net R per half-year (top list)

| Strategy | 2019 H1 | 2019 H2 | 2020 H1 | 2020 H2 | 2021 H1 | 2021 H2 | 2022 H1 | 2022 H2 | 2023 H1 | 2023 H2 |
|---|---|---|---|---|---|---|---|---|---|---|
| AT-05 | +54.1 | -17.0 | +22.1 | +100.1 | +45.1 | +26.1 | -15.2 | -7.7 | +17.4 | +72.1 |
| AT-04 | +28.1 | -9.1 | +13.3 | +134.4 | +18.0 | +14.0 | -14.8 | -5.5 | -8.3 | +28.9 |
| AT-01B | +1.2 | +0.3 | +9.8 | +28.1 | +45.8 | +9.1 | -5.2 | -1.0 | -1.6 | +21.4 |
| AT-01 | +5.8 | +0.3 | +11.9 | +16.1 | +37.1 | +8.3 | -5.2 | -1.0 | +0.3 | +10.9 |
| AT-03 | -1.3 | · | +9.5 | +28.1 | +45.8 | +1.3 | · | · | -4.9 | +22.9 |
| BASE-3 | +2.5 | -6.9 | +65.0 | +36.4 | -0.6 | +0.6 | -10.8 | -3.5 | -1.5 | +28.2 |
| F9-MTF | +4.0 | -14.2 | -12.8 | +22.8 | +21.0 | +8.1 | -9.2 | +4.6 | -6.9 | -3.5 |
| PA-14 | +4.4 | -1.0 | -2.7 | +26.9 | +17.4 | -0.2 | -3.2 | -2.0 | -5.2 | +8.2 |
| F5-BREAKOUT-RETEST | -0.3 | +9.1 | +24.0 | +4.5 | +12.9 | +6.3 | -0.7 | -17.7 | -12.6 | +6.0 |
| F1-LEVEL-PULLBACK | +3.4 | -5.7 | +2.7 | +17.1 | +5.1 | +17.7 | -1.6 | -1.0 | -9.0 | -4.4 |

## The rest (ranked)

| # | Strategy | TF | Market | Trades | Win | Avg R | 95% CI (score = low end) | PF | Positive half-years | Top-3 trades share | Top coin | Long-side avg | Stage 1 | Full IS validation | OOS 2024-01 → 2025-06 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11 | F4-FALSE-BREAKOUT | 4h | majors ⚠ | 490 | 27% | +0.02R | [-0.14R, +0.19R] | 1.03 | 6/10 | 260% | ETH 434% | +0.12R | fail (4) | **FAIL** (Stage 1, neighbourhood, costs-x2, monte-carlo, placebo) | not run (IS failed) |
| 12 | F6-COMPRESSION-BO | 4h | majors ⚠ | 187 | 29% | +0.10R | [-0.17R, +0.38R] | 1.12 | 5/10 | 91% | BTC 127% | +0.08R | fail (4) | **FAIL** (Stage 1, neighbourhood) | not run (IS failed) |
| 13 | AT-02 | 1d | top-30 PIT | 195 | 41% | -0.05R | [-0.17R, +0.08R] | 0.87 | 4/10 | — | — | — | fail (5) | **FAIL** (Stage 1, neighbourhood, costs-x2, placebo) | not run (IS failed) |
| 14 | F8-VOLUME-SIGNAL | 15m | majors ⚠ | 4826 | 35% | -0.19R | [-0.23R, -0.15R] | 0.77 | 0/10 | — | — | -0.15R | fail (4) | **FAIL** (Stage 1, ruin, neighbourhood, costs-x2, monte-carlo) | not run (IS failed) |
| 15 | F10-COUNTER-TREND | 1d | majors ⚠ | 104 | 34% | -0.14R | [-0.25R, -0.03R] | 0.53 | 3/10 | — | — | -0.01R | fail (5) | **FAIL** (Stage 1, neighbourhood, costs-x2, placebo) | not run (IS failed) |
| 16 | PA-13 | 1d | majors ⚠ | 2954 | 21% | -0.20R | [-0.30R, -0.09R] | 0.73 | 1/10 | — | — | -0.07R | fail (4) | **FAIL** (Stage 1, ruin, neighbourhood, costs-x2, monte-carlo, placebo) | not run (IS failed) |
| 17 | PA-10 | 1d | majors ⚠ | 149 | 46% | -0.19R | [-0.35R, -0.02R] | 0.65 | 3/10 | — | — | -0.04R | fail (5) | **FAIL** (Stage 1, neighbourhood, costs-x2, monte-carlo, placebo, cross-feed) | not run (IS failed) |
| 18 | CB-02 | 4h | majors ⚠ | 85 | 26% | -0.10R | [-0.44R, +0.27R] | 0.87 | 4/10 | — | — | -0.02R | fail (5) | **FAIL** (Stage 1, neighbourhood, costs-x2, placebo, cross-feed) | not run (IS failed) |
| 19 | TEAM-01 | 1h | majors ⚠ | 1975 | 25% | -0.39R | [-0.50R, -0.30R] | 0.61 | 0/10 | — | — | -0.38R | fail (4) | **FAIL** (Stage 1, ruin, neighbourhood, costs-x2, monte-carlo, placebo) | not run (IS failed) |
| 20 | F7-FRESH-ZONE | 4h | majors ⚠ | 25 | 28% | +0.07R | [-0.57R, +0.72R] | 1.09 | 3/10 | 508% | XRP 221% | +0.20R | fail (5) | **FAIL** (Stage 1, neighbourhood, placebo, cross-feed) | not run (IS failed) |
| 21 | F3-RANGE-REVERSAL | 4h | majors ⚠ | 66 | 18% | -0.04R | [-0.60R, +0.59R] | 0.95 | 3/10 | — | — | -0.22R | fail (5) | **FAIL** (Stage 1, neighbourhood, costs-x2, placebo, cross-feed) | not run (IS failed) |
| 22 | CR-02 | 5m | majors ⚠ | 6774 | 17% | -1.79R | [-1.83R, -1.75R] | 0.06 | 0/10 | — | — | -1.75R | fail (4) | **FAIL** (Stage 1, ruin, neighbourhood, costs-x2, monte-carlo, placebo) | not run (IS failed) |

## Why each strategy fails Stage 1

- **AT-05**: passes Stage 1.
- **AT-04**: passes Stage 1.
- **AT-01B**: passes Stage 1.
- **AT-01**: trades 171 (need ≥ 200)
- **AT-03**: passes Stage 1.
- **BASE-3**: trades 92 (need ≥ 200); largest symbol share 50.9% of net R (ETHUSDT; need ≤ 40%)
- **F9-MTF**: expectancy +0.008R (need ≥ +0.10R); PF(R) 1.04 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); largest symbol share 55.0% of net R (AVAXUSDT; need ≤ 40%)
- **PA-14**: trades 186 (need ≥ 200)
- **F5-BREAKOUT-RETEST**: expectancy +0.091R (need ≥ +0.10R); PF(R) 1.12 (need ≥ 1.25); largest symbol share 81.1% of net R (BNBUSDT; need ≤ 40%)
- **F1-LEVEL-PULLBACK**: expectancy +0.098R (need ≥ +0.10R); PF(R) 1.13 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); largest symbol share 55.9% of net R (BNBUSDT; need ≤ 40%)
- **F4-FALSE-BREAKOUT**: expectancy +0.022R (need ≥ +0.10R); PF(R) 1.03 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); largest symbol share 433.6% of net R (ETHUSDT; need ≤ 40%)
- **F6-COMPRESSION-BO**: trades 187 (need ≥ 200); expectancy +0.096R (need ≥ +0.10R); PF(R) 1.12 (need ≥ 1.25); largest symbol share 127.5% of net R (BTCUSDT; need ≤ 40%)
- **AT-02**: trades 195 (need ≥ 200); expectancy −0.053R (need ≥ +0.10R); PF(R) 0.87 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **F8-VOLUME-SIGNAL**: expectancy −0.187R (need ≥ +0.10R); PF(R) 0.77 (need ≥ 1.25); positive years 0 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **F10-COUNTER-TREND**: trades 104 (need ≥ 200); expectancy −0.140R (need ≥ +0.10R); PF(R) 0.53 (need ≥ 1.25); positive years 1 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **PA-13**: expectancy −0.200R (need ≥ +0.10R); PF(R) 0.73 (need ≥ 1.25); positive years 0 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **PA-10**: trades 149 (need ≥ 200); expectancy −0.190R (need ≥ +0.10R); PF(R) 0.65 (need ≥ 1.25); positive years 1 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **CB-02**: trades 85 (need ≥ 200); expectancy −0.102R (need ≥ +0.10R); PF(R) 0.87 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **TEAM-01**: expectancy −0.394R (need ≥ +0.10R); PF(R) 0.61 (need ≥ 1.25); positive years 0 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **F7-FRESH-ZONE**: trades 25 (need ≥ 200); expectancy +0.070R (need ≥ +0.10R); PF(R) 1.09 (need ≥ 1.25); positive years 2 of 5 (need ≥ 3); largest symbol share 221.3% of net R (XRPUSDT; need ≤ 40%)
- **F3-RANGE-REVERSAL**: trades 66 (need ≥ 200); expectancy −0.041R (need ≥ +0.10R); PF(R) 0.95 (need ≥ 1.25); positive years 1 of 5 (need ≥ 3); symbol concentration: no net profit to share out
- **CR-02**: expectancy −1.787R (need ≥ +0.10R); PF(R) 0.06 (need ≥ 1.25); positive years 0 of 5 (need ≥ 3); symbol concentration: no net profit to share out

## Not ranked

- BASE-2: no pre-registered spec (not ranked until registered)

---

Command: `pnpm backtest leaderboard`
