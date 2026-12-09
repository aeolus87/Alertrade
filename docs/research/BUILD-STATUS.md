# Build status — strategy backtester + paper bot

Branch `research/strategy-library` · plan: [`BACKTEST-PLAN.md`](BACKTEST-PLAN.md) · contracts: `packages/backtest/src/types.ts`

| Module | Owner (files) | Status |
|--------|---------------|--------|
| Scaffold + contracts | `packages/backtest/{package.json,src/types.ts,src/cli.ts,src/index.ts}` | ✅ done |
| Data (downloaders, store, gap check) | `src/data/**`, `src/commands/{download,check-data}.ts` | ✅ 48 tests · 218 MB downloaded, 46/46 series pass (Binance gaps ≤ 0.17% = real outages) · MEXC 1d quarantined (2018 bars on UTC+8 grid), resampled from 1h |
| Indicators + candle patterns | `packages/core/src/{moving-averages,oscillators,bands,heikin-ashi,candle-patterns,point-in-time}.ts` | ✅ verified: 233/233 core tests incl. causality tests; P-06/P-07 asymmetry noted in doc |
| Engine + metrics | `src/engine/**` | ✅ 52 tests, snapshot/restore exact, 10×80k bars in 0.8 s, portfolio-wide notional cap, wrong-side targets blocked |
| Strategies (baselines, PA-13/14, TEAM-01, F2) | `src/strategies/**`, `src/runner/**`, `src/report/**`, `src/commands/run.ts` | ✅ verified: 8 strategies + B&H, lookahead truncation test on all, 193/193 tests. First runs: TEAM-01 1h majors 2019–23 = −0.39R/trade over 1971 trades (negative gross too, every year/symbol). BASE-3 +3.1R, PA-14 +0.7R over 14 trades each, CI spans 0 |
| Paper bot (live, MEXC, paper only) | `src/paper/**`, `src/commands/bot.ts` | ✅ verified: 14 tests (exact parity with `runBacktest`, restart/crash/catch-up/gaps), no order code (public klines only), live MEXC smoke OK. Limits: bar-based fills, needs NTP clock, 5000-bar window drift |
| Validation suite + reports | `src/validate/**`, `src/commands/validate.ts` | ✅ verified: 242/242 tests (DSR reproduces the paper's example), sealed guard on `run` + `validate`, ruin flag, REGISTER backfilled (R-0001…R-0009), stage-0 specs in `docs/research/specs/` (**commit them**) |

**Validation results, in-sample 2019–2023, Binance majors, untuned: 0 of 6 pass.**
- TEAM-01 −0.39R (wiped out 2020-05)
- PA-13 −0.13R (wiped out)
- PA-10 −0.19R
- CB-02 −0.10R
- PA-14 +0.55R: fails on 104 trades (< 200) and a fragile neighbourhood (trail 16% keeps only 63%)
- BASE-3 +4.99R: fails only on 55 trades and ADA = 46% of profit (> 40%); beats placebo, survives 2× costs. Engine mark-to-market DD is 45%.

**Batch 2 (Waves 2–3, family strategies, 4h, pre-registered, one IS run each): 0 of 4 pass.**
- F1 level pullback +0.09R (233 trades)
- F6 compression breakout +0.10R (187)
- F5 breakout-retest +0.10R (321)
- F7 fresh zone +0.07R (25)

F1, F5 and F6 beat the placebo (rank ≥ 95), but expectancy is below the +0.10R bar, the CI spans 0, and the neighbourhood is fragile. The edge is **long-side only** (F1 longs +0.34R vs shorts −0.20R; F5 +0.33R vs −0.23R) and concentrated in one coin (BNB 65–70%). A long-only variant would be a NEW trial; it has not been run.

**Batch 3 (Waves 4–5, pre-registered, one IS run each): 0 of 5 pass.**

| Strategy | TF | Trades | Win rate | Avg per trade | Main reason |
|---|---|---|---|---|---|
| F3 range reversal | 4h | 66 | 18% | −0.04R | range regime too rare |
| F4 false breakout | 4h | 490 | 27% | +0.01R | zero edge; long side +0.10R, short −0.13R |
| F8 volume signal | 15m | 4795 | 35% | −0.20R | costs eat 15m stops; wiped out 2019-07 |
| F9 CR-06 daily pattern | 1d | 1681 | 46% | +0.01R | flat; negative at 2× costs; Coinbase flips sign |
| F10 counter-trend hammer | 1d | 104 | 34% | −0.14R | worse than random (placebo rank 0.8) |

**CR-02 (5m scalp), R-0019:** 6776 trades, 16.8% win rate, avg win +0.68R, avg loss −2.29R (costs exceed the stop distance), −1.79R per trade, wiped out 2019-03-31, placebo rank 2. Costs destroy 5m. The first validate (1000 placebo runs, ~2 h) was stopped before it wrote anything and rerun with 200 placebo runs, a disclosed reduction that can't change the verdict.

**Batch 4: survivorship-free point-in-time universe `binance-top30-pit`** (quarterly top 30 by 90-day volume, 586 candidates incl. 195 delisted such as LUNA and FTT; 115 distinct members 2019–23):

| | Trades | Win | Avg per trade (CI) | Top coin share | Verdict |
|---|---|---|---|---|---|
| BASE-3 majors → universe | 55 → 85 | 38% → 39% | +4.99R → **+1.41R** [0.14, 3.14] | ADA 46% → ETH 47% | FAIL (trades, concentration) |
| PA-14 majors → universe | 104 → 189 | 45% → 33% | +0.55R → **+0.21R** [−0.04, 0.48] | BNB 33% | FAIL (trades, neighbourhood by a hair) |

**Lesson:** on a fair universe the edge shrinks by 60–70%. Picking 10 of today's majors flattered the results. BASE-3 is lottery-like: 3 trades carry 88% of net R, and 38.8R of its 120R is open positions marked at the window end. With 5 slots, over 15k BASE-3 signals were blocked, and which coin got a slot depends on processing order.

**Batch 5 (2026-12-09), engine revision + own strategy + leaderboard:**

- **Engine revision:** fair slot order, and bracket prices must be > 0 (ENGINE-REVISIONS.md). No verdict flips on R-0001…R-0021.
- **AT-01** (own, `own-strategies.md`) on `binance-top30-pit`, R-0022: 171 trades, **+0.494R** (CI +0.15 to +0.93), PF 2.22.
  - It passes every gate except the 200-trade bar. That includes placebo rank 100, the neighbourhood, costs ×2 and the cross-feed.
  - **FAIL** (trades).
  - It is the best result so far, and the first whose CI excludes zero without depending on a few trades (top 3 = 49% of net R).
- **AT-01B** (AT-01 rules, 10 slots; a new pre-registered trial), R-0023: **PASS in-sample**, the first strategy ever. 257 trades, +0.419R, PF 2.03, placebo rank 100, every robustness gate.
  - Then **OOS (R-0024): FAIL**, −0.076R over 90 trades. 2025 H1 made −10.6R; altcoins −12.8R against BTC/ETH +6.0R.
  - The edge depended on the 2020–21 altcoin regime. Dead under the protocol, with no tuned rescue.
- **AT-02** (own; AT-01 mirrored to the short side, 10 slots, pre-registered with a funding stress and a delisting check), R-0025: **FAIL in-sample**. 195 trades, **−0.053R**, PF 0.87, placebo rank 79.
  - Only 2 of 5 years were positive: 2022 +17.0R and 2023 +8.2R, against 2019 −11.4R, 2020 −8.7R and 2021 −15.5R (0 of 21 trades won).
  - Crypto downtrends bounce hard, so the shorts rarely ran: the average win was +0.84R.
  - Dead. No OOS run, and no AT-02B.
- **Engine addition `ctx.peer`** (another symbol's series, strictly before the current bar; ENGINE-REVISIONS.md). A leaderboard rerun reproduced all 19 earlier strategies exactly.
- **AT-03** (own; AT-01 coin rules plus a new-entry filter of BTC's previous close above its 200-day SMA, 10 slots): **PASS in-sample** (R-0026; 238 trades, +0.426R, PF 2.05, placebo rank 100). Then **OOS FAIL** (R-0027): 89 trades, −0.078R, nearly identical to AT-01B.
  - BTC was above its 200-day SMA on 79% of OOS days, so the filter removed only one OOS trade. Altcoin breakouts failed while BTC was healthy.
  - Dead. The sealed holdout was not touched, and there is no AT-03B.
- **Engine addition `ctx.members`** (who a ranking may compare against; universe members at the bar close). A leaderboard rerun reproduced all 20 earlier strategies exactly.
- **AT-04** (own; weekly relative-strength rotation on top-30, 90-day momentum, top 5 / buffer 10, 10 slots), R-0028: **FAIL** on the neighbourhood gate, although it is the best in-sample result yet: 276 trades, +0.721R, PF 2.69, placebo rank 100.
  - With `exitRank` 8, expectancy is +0.342R (47% of base).
  - One THETA trade made 38% of net R, and the top 10 trades made 97%; 2021 alone made +152R.
  - Dead, with no OOS or sealed run.
- **Lesson across AT-01…04 and BASE-3:** every positive result rides the 2020–21 altcoin season. One season in the data cannot separate an edge from a lucky regime.
- **Leaderboard:** it now shows the full in-sample validation verdict and its failed gates next to Stage 1.
- **External research** (`sources/external-bots-and-literature.md`) on existing bots and the literature:
  - LLM bots: no edge, and they cannot be backtested.
  - Grid/DCA: no independent evidence.
  - Funding carry: about 7% p.a. in 2019–24, but 3–5% in 2026.
  - **Time-series momentum has the strongest evidence**, and cross-sectional momentum is weak.
- **AT-05** (weekly time-series momentum, own 28-day return > 0, top-30, 10 slots): **PASS in-sample, every gate** (R-0029; 412 trades, +0.721R, PF 3.23; top score +0.39R). **OOS FAIL on the decay ratio** (R-0030): +0.181R over 140 trades, PF 1.50, both years positive, altcoins positive.
  - That is 25% of IS (the gate needs 50%), and the CI includes zero.
  - Dead under the protocol, with no sealed run. It is still the first OOS-positive strategy.
  - Real drawdowns were 24.5% / 31.1% at 1% risk, far above the Monte Carlo p95 of 10.2%, because positions are correlated.
- **Measurement fix (protocol revision, ENGINE-REVISIONS 2026-12-09 latest).**
  - Added account-level metrics, a block bootstrap of daily account returns, and the plan §4 baselines (BTC hold, BTC above its 200-day average, equal-weight top-30), plus α/β.
  - New IS gates: `2f-equity-bootstrap` and `7-baselines`. New command: `pnpm backtest portfolio`. Reports are in [`PORTFOLIO.md`](PORTFOLIO.md) (IS) and [`PORTFOLIO-OOS.md`](PORTFOLIO-OOS.md).
  - **First results:**
    - **In-sample:** no strategy beats BTC by a statistically meaningful margin. AT-05 (Sharpe 1.16) and AT-04 (1.10) edge past BTC hold (1.06); every other strategy is below it. AT-05's α vs BTC is +27%/yr, but t = 1.5, which is indistinguishable from zero.
    - **Out-of-sample:** AT-05 had Sharpe 0.44, against 1.48 for BTC hold and 0.91 for BTC above its 200-day average. At the same volatility, the BTC trend rule made +36.8%/yr with an 18.6% max DD; AT-05 made +17.8% with 31.1%. AT-05's α vs the trend rule was −0.9% (t −0.0).
    - **Drawdowns at the registered sizing** (1% risk, 10 slots): the block-bootstrap p95 is 61% IS / 65% OOS for AT-05, against 10.2% from the old trade reshuffle. AT-05 is a nearly fully invested crypto book with β 0.44 to BTC.
    - **The BTC trend rule is no drawdown cure either:** a 64.4% max DD IS (2021 whipsaws), checked with an independent script.
- **Perp data:** `pnpm backtest download-perp` fetched the Binance USDⓈ-M funding history and daily perp klines for 147 perps, 2020-01 → 2026-11, all checksums verified (gitignored).
- **Carry simulator** (`src/carry`, `pnpm backtest carry`) with carry-specific gates.
- **AT-06** (weekly funding carry): pre-registered, then **IS FAIL on the placebo** (R-0031).
  - The registered sizing rule let positions grow with price: an ETH short was held 749 days through an 18.8× rise and would have been liquidated at 1× margin.
  - So the +23.7%/yr is not carry at 5% per leg. A corrected, weekly-resized trial needs the user's approval, with this disclosed.
- **AT-07** (AT-06 plus weekly resize to 5% and a liquidation gate; user-approved): **IS FAIL** on liquidation only (R-0032).
  - +8.9%/yr, Sharpe 6.6, max DD 0.7%, beats the placebo (thinly) and BTC; every other gate passed.
  - 11 positions had real pumps of ≥ 1.8× within a week (ETC May 2021 up to 4×, DOGE Oct 2022 2.5×), which would liquidate a 1× isolated short.
  - In-sample carry data is now fully seen. Any further carry trial can only be judged on OOS and sealed.
- **AT-08** (AT-07 with 3.33% per leg, 2× short margin and a 1.5× daily-close resize trigger; user-approved as the last carry trial, judged on OOS and sealed): **sealed FAIL** (R-0033 to R-0035).
  - In-sample +5.8%/yr (seen before, not evidence), OOS +3.3%/yr PASS, sealed +0.7%/yr FAIL (12% of in-sample, below the 50% bar).
  - No liquidations; it beat random-coin carry and BTC at every stage, but the premium has decayed to below a risk-free yield.
  - **Carry is closed.**
- **`pnpm backtest leaderboard`** re-runs every pre-registered strategy and ranks by the low end of the 95% CI. Top 4: AT-01 +0.15R, BASE-3 +0.02R, F9 −0.02R, PA-14 −0.03R. Full table in LEADERBOARD.md.

**Pattern across 15 strategies:** the long side keeps beating the short side (F1, F4, F5), and the shorter the timeframe, the worse the costs hit (5m −1.79R, 15m −0.20R, 1h −0.39R).

**Known issues:**
- The engine accepts a long stop ≤ 0 (seen on the post-crash LUNA re-entry). It should be treated as invalid.
- When slots are full, the engine fills same-bar signals in symbol order. With many symbols, results depend on that order; a fair rule would be random or ranked.
- `packages/core/src/market-zones.ts` is not point-in-time on full arrays. That's fine for the live scanner, but it must not be used in backtests; the strategies re-derive zones from confirmed swings.
- The MEXC cross-feed is "not testable" for strategies declaring 1w, because the resampled MEXC 1w has gaps in 2018-08, inside the warm-up window.
| Web pages `/backtests`, `/bots` (read-only) | `apps/web`, `apps/server` | ✅ verified: server 111/111, web 45/45, build OK, checked in browser (no console errors). GET-only routes, path-param allowlist |

**Forward arena ARENA-01 (pre-registered 2026-12-09, [FORWARD-ARENA.md](FORWARD-ARENA.md)):** the top-10 goal moved to forward paper data, judged against BTC hold, BTC above its 200-day average and each bot's own coins held. Candidates `at05-binance-top30`, `at01b-binance-top30`, `at03-binance-top30` (Binance 1d, frozen 2026-Q4 top 30, 10 slots) run beside the four MEXC controls below. Verdict on 2027-06-07 (interim snapshot 2027-03-09, report only): ≥ 20 trades, return > 0 and above all three benchmarks, max DD < 30% and no worse than BTC hold. `pnpm backtest arena` prints the table and writes [ARENA.md](ARENA.md). REGISTER ARENA-01, R-0036 to R-0039. **ARENA-02** (same rule and dates) adds `at09-binance-top30` (AT-09, a 1/2/4/8-week momentum vote) and `at10-binance-btceth` (AT-10, the same on BTC + ETH). Both passed their pre-registered in-sample sanity check (R-0040, R-0041), written to [ARENA-02.md](ARENA-02.md). `pnpm backtest arena` now prints every arena.

**Forward paper bots (restarted 2026-12-09 03:49 UTC after an engine revision; all had 0 trades and were archived first; compounding ON, random slot order).** `at01-mexc-majors` (AT-01 1d, tracking) was added. The original line follows:

**Forward paper bots (started 2026-12-08 05:30 UTC, MEXC majors, long-only, 1% risk, $10k paper):** `team01-mexc-majors` (TEAM-01 1h, a tracking bot: it failed the backtest, so this checks live matches the backtest), `pa14-mexc-majors` (PA-14 1d), `base3-mexc-majors` (BASE-3 1d). Detached `nohup` processes with logs in `data/paper-logs/`. They stop on reboot. Restart with `pnpm backtest bot start --id <id>`, which resumes from the stored state.

**Decided 2026-12-08:**
- Risk **1%/trade**.
- **Compounding ON for paper/live sizing** (1% of current equity, kept as a toggle).
- Validation and backtests stay **non-compounding** (R-based gates, as pre-registered).
- Fees 0.1%/side, slippage 5 bps (10 on stops), max 3 losses/day, live = long-only (MEXC spot).

**Still open:** the team's exact TEAM-01 settings (until then: our interpretation).

**Data:** Binance USDT from Aug 2017 (main) · Coinbase BTC/ETH-USD from Dec 2016 (10-year) · MEXC from 2018–19 (cross-check).
