# Forward arena (ARENA-01): pre-registration

**Paper trading only.** No real orders, no real money. Registered 2026-12-09 and committed before the three candidate bots were started. The machine-readable copy is [`specs/ARENA-01.json`](specs/ARENA-01.json); `pnpm backtest arena` reads it and writes the live table to [`ARENA.md`](ARENA.md).

## Why

After 35 register rows, no strategy has passed the full protocol, and none beats holding BTC with significance (REGISTER R-0001 to R-0035, LEADERBOARD.md). The binding limit is data, not ideas:

- Every positive in-sample result rides the single 2020–21 altcoin season.
- The out-of-sample window (2024-01 → 2025-06) has been used several times, and two variants were already aimed at the same OOS failure (AT-01B → AT-03).
- The sealed window (2025-06 →) is partly known: BTC fell from about 84k in 2026-10 to about 47k in 2026-12, and AT-08's sealed run showed BTC's Sharpe there (−0.70).

The only data nobody has seen is the future. So the "top 10" goal becomes a live leaderboard on forward paper data, judged against holding BTC, with rules fixed before the first forward bar.

## Roster

All bots: 1% risk per trade on 10,000 paper USDT, compounding ON (the user's paper default since 2026-12-08), long only, max 3 losses/day, 3-bar cooldown after a loss, random slot order (seed 1), costs 0.1% per side + 5 bps slippage (10 bps on stop exits). Fills are bar-based: next open, stops and targets on bar ranges.

| Bot | Strategy | Role | Feed | Slots | Why it is here |
|---|---|---|---|---|---|
| `at05-binance-top30` | AT-05 weekly time-series momentum | candidate | Binance 1d, 30 coins | 10 | Best in-sample score (+0.72R, every IS gate passed); OOS +0.18R, FAIL on the 50%-of-IS ratio (R-0030) |
| `at01b-binance-top30` | AT-01B trend-regime breakout | candidate | Binance 1d, 30 coins | 10 | IS PASS (R-0023); OOS FAIL −0.08R (R-0024) |
| `at03-binance-top30` | AT-03 = AT-01B + BTC above its 200-day average | candidate | Binance 1d, 30 coins | 10 | IS PASS (R-0026); OOS FAIL −0.08R (R-0027) |
| `at01-mexc-majors` | AT-01 | control | MEXC 1d, 10 majors | 5 | Already running since 2026-12-09; failed Stage 1 on trade count only (R-0022) |
| `base3-mexc-majors` | BASE-3 EMA 50/200 | control | MEXC 1d, 10 majors | 5 | Already running; failed Stage 1 |
| `pa14-mexc-majors` | PA-14 200-day-high breakout | control | MEXC 1d, 10 majors | 5 | Already running; failed Stage 1 |
| `team01-mexc-majors` | TEAM-01 (team, 1h) | control | MEXC 1h, 10 majors | 5 | Already running; weakest in-sample (−0.39R) |

Each strategy's parameters are exactly its registered spec (`specs/<ID>@binance-top30-pit.json`, `specs/TEAM-01.json`). None is a new trial. Every strategy here already **failed** the backtest protocol, so a forward PASS can't revive it under that protocol; it would only mark it as the best forward candidate to keep tracking (see "What a PASS means").

**Deviations from the backtest specs, decided before any forward bar:**

- **Universe.** The specs use the point-in-time top 30 by Binance volume, rebalanced each quarter. The paper bot needs a fixed list, so the candidates trade the **2026-Q4 members, frozen** (basket `top30-2026q4` in `packages/backtest/src/data/presets.ts`): BTC, ETH, SOL, ZEC, XRP, BNB, NEAR, DOGE, SUI, UNI, RE, ENA, ADA, TRX, PEPE, LINK, WLD, PUMP, AVAX, TAO, TRUMP, XPL, XLM, LTC, BANK, ARB, AAVE, ONDO, TUT, DEXE. The list was fixed before the forward window, so it carries no survivorship bias. It does go stale after the 2027-01-01 and 2027-04-01 rebalances, and that's accepted.
- **Compounding** is ON (the specs' backtests are non-compounding). At 1% risk over 6 months the difference is small.
- **Controls** keep their existing settings (MEXC majors, 5 slots). They are not restarted.

## Benchmarks

Each benchmark is computed over each bot's own window (from 2026-12-09 00:00 UTC, or from the bot's first trading bar if later: TEAM-01 trades from 03:00 UTC), paying the same entry costs (0.1% + 5 bps) and marked at closes with no exit cost, like the bots' marked-to-market equity. BTC prices come from the Binance BTCUSDT 1d candles stored by `at05-binance-top30`.

1. **BTC hold:** buy BTC at the open of 2026-12-09 and hold.
2. **BTC trend:** hold BTC for a day only if the previous daily close is above the average of the previous 200 closes; otherwise cash. Switches trade at the open and pay costs both ways. In a falling market this sits in cash, so beating it takes more than staying out.
3. **Own coins held:** split the account equally over the bot's own coins at the open of 2026-12-09 and hold.

## Dates

- **Forward window start:** 2026-12-09 00:00 UTC, the first bar every bot trades.
- **Interim:** 2027-03-09 (day 90). A snapshot is recorded in REGISTER. It is report only; nothing is decided, except by the drawdown kill.
- **Verdict:** 2027-06-07 (day 180), on the window [2026-12-09, 2027-06-07).
- **Extension:** a bot with fewer than 20 closed trades on 2027-06-07 is judged once more, under the same rule, on [2026-12-09, 2027-12-09). A bot still under 20 trades then is a FAIL.

## Verdict rule

A bot **passes** only if all of these hold on its verdict window:

1. at least **20 closed trades**;
2. return (marked to market) **> 0**;
3. return **above all three benchmarks**;
4. max drawdown **below 30%** and **no worse than BTC hold's** max drawdown.

**Kill rule:** a drawdown of 30% or more fails a bot at any time before its verdict. It keeps running as a tracked control unless the user says to stop it.

Until the verdict date, the table shows **RUNNING** and lists the checks that would fail if judged on the latest bar. That list is information, not a result.

## What a PASS means, and doesn't

- **It means:** on six months of data nobody had seen, the bot beat holding BTC, a simple BTC trend rule and its own coins, with acceptable drawdown. It becomes the reference strategy for the next forward period. **Still paper only.**
- **It doesn't mean** the edge is proven. Twenty to forty trades and 180 daily returns are a small sample, and with seven bots the chance that at least one passes by luck is several times that of a single bot. A PASS earns another pre-registered forward period; it is not a claim of profitability.
- **A FAIL is final** for this arena. No parameter changes are made to rescue a bot. A changed strategy is a new trial with a new spec, and it starts a new forward window.

## Disclosures

- **Market state known at registration:** BTC is about 47k after falling from about 84k in 2026-10. The long-only bots will likely sit mostly in cash early on, and the BTC trend benchmark is currently in cash.
- **Replay seen during plumbing tests:** on 2026-12-09 at about 10:45 UTC, after this roster and these rules were written but before this commit, the pipeline was tested on throwaway bots backdated 120 days (2026-08-11 → 2026-12-08, in a scratch folder, not in `data/paper`). That showed:
  - AT-05 +25.9% (16 trades), AT-01B +5.3% (17 trades), BASE-3 −8.6% (12 trades);
  - BTC hold −26.1% and BTC trend +2.8% over the same days.

  This window lies inside the sealed holdout. AT-05 and AT-01B already failed OOS, so no sealed run will ever be made for them. The replay is not evidence and changed nothing here; it is recorded as REGISTER R-0036 (VIEWED-SEALED).
- The engine has no funding or borrow model; that's irrelevant here, since every bot is long-only spot.

## How to run

```bash
pnpm backtest arena            # prints the table and writes docs/research/ARENA.md
pnpm backtest bot status       # per-bot detail
```

The bots are detached processes with logs in `data/paper-logs/`. They stop when the computer shuts down. After turning it back on, run `pnpm paper:resume`: it restarts every bot that isn't running, and each one replays the closed bars it missed (same trades as if it had kept running; fills are bar-based). On the team's Mac this runs by itself: a local LaunchAgent (`com.alertrade.paper-resume`, kept out of this public repo because it holds local paths) runs the same script at login and every 30 minutes. Bots already running are left alone. To remove it: `launchctl bootout gui/$(id -u)/com.alertrade.paper-resume`, then delete `~/Library/LaunchAgents/com.alertrade.paper-resume.plist`. A second local agent (`com.alertrade.arena-notify`) runs `packages/backtest/scripts/arena-notify.mjs` every day at 08:10 Philippine time, and at login if that run was missed. It waits for the daily bots to process the new close, rebuilds the `ARENA*.md` tables, appends one line per bot to `data/paper-logs/arena-daily.log`, and shows a macOS notification with the day's summary. It runs at most once per daily bar. Remove it the same way (`com.alertrade.arena-notify`).

## ARENA-02

Registered 2026-12-09, committed before AT-09 and AT-10 were validated or started. Machine-readable copy: [`specs/ARENA-02.json`](specs/ARENA-02.json). **Same dates, benchmarks and verdict rule as ARENA-01.** Only the roster differs.

| Bot | Strategy | Feed | Slots |
|---|---|---|---|
| `at09-binance-top30` | AT-09: weekly time-series momentum, vote over 7/14/28/56-day returns (enter on 3 or 4 of 4 positive, exit at 2 or fewer), 3 × ATR(20) fixed stop | Binance 1d, frozen 2026-Q4 top 30 | 10 |
| `at10-binance-btceth` | AT-10: AT-09 unchanged, BTCUSDT + ETHUSDT only | Binance 1d, 2 coins | 2 |

**Why these two:** time-series momentum at 1–8 week horizons has the strongest published evidence for crypto. AT-05 used one 28-day lookback; a vote over 1, 2, 4 and 8 weeks removes the bet on a single lookback. AT-10 keeps only the two most liquid coins, where the evidence is strongest. Both are partly motivated by AT-05 failing its OOS ratio (R-0030), so they are not independent of AT-05.

**In-sample is a sanity check, not a verdict.** Decided before running it: a bot enters the arena only if its in-sample run (2019-01-01 → 2024-01-01) shows no ruin, at least 30 trades and expectancy above 0R net. The full in-sample gates are reported for information. Out-of-sample and sealed are not run: both windows are contaminated by earlier looks (see "Why" above).

**More bots, more luck:** with nine bots across both arenas, the chance that at least one passes by luck is higher still. A PASS in either arena earns another pre-registered forward period, nothing more.

**In-sample sanity results (2026-12-09, after the ARENA-02 commit `43b0bf5`):** both pass the entry check and were started on 2026-12-09, trading from the 2026-12-09 00:00 UTC bar like ARENA-01.

| | Trades | Expectancy | Lowest equity | Entry check | Full IS gates (information only) |
|---|---|---|---|---|---|
| AT-09 (R-0041) | 508 | +0.558R | 92.4% | **pass** | FAIL on 2f-equity-bootstrap only (p95 DD 45.8%); account Sharpe 1.32 vs BTC hold 1.06 |
| AT-10 (R-0040) | 69 | +1.060R | 97.8% | **pass** | FAIL on 1-is (69 < 200 trades) and neighbourhood (lb2 = 11 keeps 64%); account Sharpe 1.23 vs BTC hold 1.06 |

These in-sample numbers sit on data seen many times before and are not evidence. The forward window decides.
