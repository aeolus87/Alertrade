# Engine revisions

Changes to the backtest engine (`packages/backtest`) that can change a backtest's numbers. Rows in [`REGISTER.md`](REGISTER.md) are never edited. This file records which past runs a revision touches, by how much, and whether a verdict could change. Impact checks rerun stored configurations read-only: they add no register rows and are not trials.

## 2026-12-09 (latest): account-level measurement and plan §4 baselines, a protocol revision

### Why

AT-05's real drawdowns were 24.5% (IS) and 31.1% (OOS) at 1% risk, yet gate 2d's p95 said 10.2%.

- **2d's blind spot.** 2d reshuffles closed trades one at a time. It cannot see ten correlated positions falling on the same days.
- **Baselines never checked.** Plan §4 required every strategy to beat buy-and-hold and a plain trend filter, and nothing checked it.
- **When the rules were fixed.** This revision was written and committed before any account-level result on real data was looked at.

### What changed

- **`src/portfolio/`** computes these, with tests in `src/portfolio/portfolio.test.ts`:
  - account statistics from daily returns: annual return, volatility, Sharpe, Sortino, real max drawdown, Calmar, and the longest time underwater;
  - a stationary block bootstrap of daily account returns;
  - benchmarks with the engine's costs and next-open fills: BTC hold, BTC above its 200-day average, and equal weight of the universe, rebalanced weekly;
  - OLS α/β with Newey–West standard errors.
- **New gate `2f-equity-bootstrap`:**
  - 2,000 paths, mean block 20 days, seed 42; the account's p95 max drawdown must be < 30%. It sits beside 2d, which stays.
  - It gates the in-sample stage and is reported on OOS and sealed runs.
- **New gate `7-baselines`:** the account's Sharpe must beat the best benchmark's Sharpe over the same window. It gates in-sample only.
  - When the benchmark data is missing it is not-testable and does not fail the verdict, the same as cross-feed. Real runs always have Binance BTCUSDT.
- **New command `pnpm backtest portfolio [--stage is|oos]`** shows all of it for every registered strategy and writes `docs/research/PORTFOLIO.md`.
  - `--stage oos` lists only strategies whose OOS validation has already run.
  - The sealed window is never available there.
- **Leaderboard refactor.** The leaderboard and portfolio commands now share `src/leaderboard/registered.ts`, which runs each registered strategy. No behaviour change.

### Impact on past runs

- **Engine and trades:** none. Trades, metrics and earlier gates are unchanged.
- **Past verdicts:** not re-labelled. Every strategy that passed in-sample (AT-01B, AT-03, AT-05) had already failed out-of-sample. The new gates can only make a verdict stricter, so no earlier failure can turn into a pass.

## 2026-12-09 (later): `StrategyContext.members` (who to rank against), an addition

### What changed

- **`ctx.members()`** returns the symbols a cross-sectional rule may compare against, sorted.
  - The engine returns every symbol of the run seen so far (fed or primed).
  - In a point-in-time universe run, `withUniverse` narrows it to the universe members at the bar's close. That is the same time new entries are gated at, so a ranking never compares against a coin that only joined the universe later.
  - Data is read with `peer`, under its strictly-before rule.
- **`withUniverse` now also wraps `manage`**, so rank-based exits see the narrowed list too.
  - It passes a context that inherits from the engine's (`Object.create`), with only `members` overridden.
  - Entry gating is unchanged.
- **Tests.** `src/engine/peer.test.ts` covers the engine's list. `src/universe/universe.test.ts` covers the quarterly narrowing in `onBar`. The test helper's `makeContext` serves the coin's own series through `peer`, as the engine does.

### Impact on past runs

None. A leaderboard rerun after the change (AT-04 skipped) reproduces all 20 earlier strategies exactly against `results/leaderboard/20261209-053730`: trades, expectancy, total R and CI.

## 2026-12-09: `StrategyContext.peer` (another symbol's series), an addition

### What changed

- **`ctx.peer(symbol)`** returns another symbol's base series from the same run, for market-wide filters such as "BTC above its 200-day average".
  - Its `index` is that symbol's last bar whose openTime is strictly before the current bar's openTime. A peer bar of the same timestamp is never visible, whichever symbol is fed first. So batch runs and the paper bot see the same thing under any slot order.
  - It returns null when the symbol is not in the run or has no earlier bar.
- **`Simulator.observe(symbol, candles)`** registers a symbol's candles without feeding a bar. Peer candles are derived data and are not in the snapshot. The paper bot primes every base series with `observe` when it loads or seeds them, so a resumed bot sees peers from its first step.
- **Tests.** `src/engine/peer.test.ts` covers the visibility rule, feed-order independence (legacy and random slot orders), priming, and a missing symbol. The lookahead guard now runs every strategy with a second synthetic symbol (BTCUSDT) and primes peers after its mid-run restore.

### Impact on past runs

None by construction. No strategy before AT-03 calls `peer`, and the engine's fills, sizing, exits and slot order are untouched. Checked: a leaderboard rerun after the change (AT-03 skipped) reproduces all 19 earlier strategies exactly against `results/leaderboard/20261209-052542`: trades, expectancy, total R and CI.

## 2026-12-08: fair slot order, bracket prices must be > 0

### What changed

**1. Slot order: `RiskConfig.slotOrder` and `RiskConfig.slotSeed`.**

Where contention is decided: the engine is single-pass. Each time step makes one `Simulator.onBar(symbol, bar)` call per symbol, and each call does the following in order:

1. fills that symbol's pending entry at the open, sized against the notional headroom that open positions leave at that moment (no headroom → `zero-size`);
2. runs intrabar stop, target and trail exits;
3. runs time-stop and `manage()` exits at the close;
4. checks the new signal at the close against open positions plus resting orders (`max-concurrent`) and the daily loss breaker.

Everything a symbol does in its call is visible to every symbol fed after it in the same step. So the order of the calls within one step is the allocation rule for the last slot and the last headroom.

Before this revision, `BarFeed.step` (backtests) fed a step's symbols in `Object.keys(data).sort()` order. `PaperBot.processBuffered` (live and catch-up) used its sorted symbol list. The alphabetically first symbol always won.

The new behaviour:

- `orderBySlot` (`src/engine/slot-order.ts`) orders every step, and BarFeed and the paper bot (catch-up and live alike) share it.
  - `'random'` sorts by `slotKey(slotSeed, bar openTime, symbol)`: a murmur3-finalizer chain over the seed, both 32-bit words of openTime and FNV-1a(symbol). Ties are broken by code-unit order. Each step gets a new permutation, and every symbol is equally likely to go first. In a 20 000-step test with 5 symbols, first places were within 6% of each other and χ² < 18.47.
  - `'symbol'` uses code-unit order, which is exactly the old rule.
- The key uses only the bar's own openTime and the symbol: no state, nothing from the future, nothing from other symbols. A run cut at time T equals the full run before T.
- The Simulator throws if a step arrives in any other order, so a backtest and the paper bot cannot resolve contention differently.
- Under `'random'`, per-symbol state is kept in code-unit order, so floating-point sums (equity marks) do not depend on the step's permutation. Under `'symbol'`, state stays in first-seen order as before.
- `DEFAULT_RISK` now has `slotOrder: 'random', slotSeed: 1`. New `result.json`, `validation.json` and paper-bot `config.json` files store both fields explicitly.

**A missing field means `'symbol'`** (and a missing `slotSeed` means 1). The reasons:

- Every config, result and paper-bot snapshot written before the field existed was produced by the `'symbol'` rule.
- Reading a missing field as `'symbol'` keeps every old run reproducible bit for bit. The impact check below confirms this on all 21 past runs.
- A live bot's record continues under the rule it started with, instead of changing silently mid-record.
- Reading a missing field as `'random'` would silently change old results whenever they are rerun.
- New work never relies on the fallback, because the defaults set `'random'` explicitly.

**2. Bracket prices must be finite and > 0.**

- A stop ≤ 0 or non-finite is blocked as `invalid-stop`. Before, a long with a stop ≤ 0 was accepted. Such a stop can never trigger, and the risk per unit exceeds the entry price, so the R-multiple understates the move.
- A target ≤ 0 or non-finite is treated like a wrong-side target (`invalid-stop`). Before, a short with a target ≤ 0 was accepted, although that target can never be reached. A NaN target used to throw.
- A stop or limit entry price ≤ 0 is blocked as `invalid-stop`. A non-finite entry price still throws, because it is a strategy bug.
- ATR trailing and `manage()` moveStop never set a stop ≤ 0; such candidates are ignored. A pending order restored with a stop or target ≤ 0 is cancelled at the fill as `invalid-stop`.
- Precedence is unchanged: `acceptSignal` checks the bracket first. A signal with an invalid bracket is therefore recorded as `invalid-stop` even when cooldown or slots would also have blocked it.
- `BlockReason` is unchanged.

**3. Gate `2e-slot-order` (informational, status always `info`).**

- The gate reruns the stage backtest with 5 more seeds: the base seed + 1 … + 5, fixed in advance. It reports the min, median and max of trades and expectancy, and the share of signals blocked for slots or notional (`max-concurrent` + `zero-size`).
- It is skipped, with a note, for a single symbol or when the base run never blocked a signal for slots or notional.
- It appears in `validation.json` and `validation.md`. The reruns are not trials and are not counted in the DSR.

**4. Paper bot.**

- A bot's `config.json` (`engine.risk`) stores its slot order. New bots get `'random'` with seed 1.
- On resume, a bot created before this revision has the missing fields pinned to `'symbol'` (seed 1). The pin is written to `config.json` and to the snapshot, and the bot emits one `config-changed` event with reason `legacy-slot-order`.
- The price rule applies to every bot, because it is a correctness fix. The three live bots (`base3-`, `pa14-` and `team01-mexc-majors`) had no trades, positions or pending orders when the revision was made.

**Side effect on pre-registration.** The specs in `docs/research/specs/` predate the slot fields. A new validation run with the default config will note that the engine config differs from the pre-registered spec. That is accurate. Whether to re-register is a separate decision.

### Why

- **Slot order.** Allocating by name makes the ticker part of the strategy. The effect is largest where slots are scarce:
  - BASE-3 on the 10 majors with 5 slots (R-0005) blocked 93.8% of its signals for slots. Across six random seeds its IS expectancy ranges from +3.735R to +6.273R; the stored figure is +4.994R.
  - On the 115-listing universe (R-0020), 98.5% of signals were blocked. Expectancy ranges from +0.973R to +2.338R; the stored figure is +1.413R.
  - Each stored figure is one draw of an arbitrary rule, and a biased one: the alphabetically first symbols got the slots.
- **Prices.** Real cases in past runs, all around crashes when ATR-based brackets were wider than the price:
  - R-0005 and R-0020 (BASE-3): LINKUSDT longs on 2020-03-16 (stop −0.005, entry 2.09) and 2020-03-18 (stop −0.120, entry 1.87) were traded at +7.78R and +8.31R. Those R-multiples are measured against a risk larger than the entry price.
  - R-0020: a LUNAUSDT long on 2022-05-13 (entry 0.00032, stop −31.97) was held to the run's end at −0.000R.
  - R-0003 and R-0004 (TEAM-01): three shorts on 2020-03-13 16:00 (ADA, BNB, BTC) had 2R targets below zero, for example BTC at −322.89. All three were stopped out at about −1R.
  - R-0010 (F1): a LTCUSDT short on 2021-05-21 had a target of −126.56. It held a slot for 2.6 years, until the run's end.
  - R-0013 (F5): four shorts had targets ≤ 0. One of them (LINK, 2021-05-21) was held to the run's end.
  - R-0012 (F6): 25 short entry orders with targets ≤ 0 had expired unfilled. They are now blocked as `invalid-stop` at the signal; trades and metrics are unchanged.

### Impact on past runs (R-0001 … R-0021)

**How the check was run (2026-12-09).**

```sh
node --max-old-space-size=4096 packages/backtest/dist/validate/slot-order-impact.js \
  --baseline-engine <dist built before the revision> [--only R-0005,…] [--json <file>]
```

For each run row in REGISTER.md, the script:

- reads the stored config, parameters, window and universe from `validation.json` or `result.json`;
- reloads the data, checking it against the stored data hash (and the universe file against its stored sha256);
- reruns only the base backtest under:
  - the pre-revision engine;
  - `'symbol'`;
  - the pre-revision engine with the price rule emulated;
  - `'random'` with seeds 1–6 (seed 1 is the new default; 2–6 are the seeds the gate uses).

The emulation is a strategy wrapper that gives stop NaN to any bracket with a price ≤ 0. The old engine blocks such a signal as `invalid-stop` at the same point where the new engine does.

The script writes nothing under `results/`, adds no REGISTER rows and runs no validation.

**Reproduction.**

- The pre-revision engine reproduces all 21 stored runs exactly, so the data and strategy code have not drifted.
- `'symbol'` reproduces 15 of 21 runs exactly:
  - for `result.json` runs: trades, blocked signals, equity and metrics;
  - for validations, which store only metrics: the full metrics object.
- The other 6 differ only because of the price rule. For all 21 runs, `'symbol'` equals the pre-revision engine with the price rule emulated, exactly (trades, blocked signals, equity, metrics). So the `'symbol'` slot rule is the old feed order, bit for bit.
- Single-symbol runs R-0001 and R-0002 are identical under both rules: all six random seeds reproduce the stored `result.json` exactly.

| Run    | Hypothesis         | Scope                          | Pre-revision = stored | `'symbol'` = stored                   | `'symbol'` = pre-revision + price rule | Signals now `invalid-stop` |
| ------ | ------------------ | ------------------------------ | --------------------- | ------------------------------------- | -------------------------------------- | -------------------------- |
| R-0001 | BASE-3             | binance BTCUSDT 1d             | yes                   | yes                                   | yes                                    | 0                          |
| R-0002 | PA-14              | binance BTCUSDT 1d             | yes                   | yes                                   | yes                                    | 0                          |
| R-0003 | TEAM-01            | binance majors 1h              | yes                   | no (metrics, trades, blocked, equity) | yes                                    | 3                          |
| R-0004 | TEAM-01            | binance majors 1h              | yes                   | no (metrics)                          | yes                                    | 3                          |
| R-0005 | BASE-3             | binance majors 1d              | yes                   | no (metrics)                          | yes                                    | 18                         |
| R-0006 | PA-14              | binance majors 1d              | yes                   | yes                                   | yes                                    | 0                          |
| R-0007 | PA-13              | binance majors 1d              | yes                   | yes                                   | yes                                    | 0                          |
| R-0008 | PA-10              | binance majors 1d              | yes                   | yes                                   | yes                                    | 0                          |
| R-0009 | CB-02              | binance majors 4h              | yes                   | yes                                   | yes                                    | 0                          |
| R-0010 | F1-LEVEL-PULLBACK  | binance majors 4h              | yes                   | no (metrics)                          | yes                                    | 2                          |
| R-0011 | F7-FRESH-ZONE      | binance majors 4h              | yes                   | yes                                   | yes                                    | 0                          |
| R-0012 | F6-COMPRESSION-BO  | binance majors 4h              | yes                   | yes                                   | yes                                    | 25                         |
| R-0013 | F5-BREAKOUT-RETEST | binance majors 4h              | yes                   | no (metrics)                          | yes                                    | 5                          |
| R-0014 | F3-RANGE-REVERSAL  | binance majors 4h              | yes                   | yes                                   | yes                                    | 0                          |
| R-0015 | F4-FALSE-BREAKOUT  | binance majors 4h              | yes                   | yes                                   | yes                                    | 0                          |
| R-0016 | F8-VOLUME-SIGNAL   | binance majors 15m             | yes                   | yes                                   | yes                                    | 0                          |
| R-0017 | F9-MTF             | binance majors 1d              | yes                   | yes                                   | yes                                    | 0                          |
| R-0018 | F10-COUNTER-TREND  | binance majors 1d              | yes                   | yes                                   | yes                                    | 0                          |
| R-0019 | CR-02              | binance majors 5m              | yes                   | yes                                   | yes                                    | 0                          |
| R-0020 | BASE-3             | binance-top30-pit 1d, 115 lst. | yes                   | no (metrics)                          | yes                                    | 67                         |
| R-0021 | PA-14              | binance-top30-pit 1d, 115 lst. | yes                   | yes                                   | yes                                    | 0                          |

"Signals now `invalid-stop`" counts signals that the revised engine blocks as `invalid-stop` and the old engine traded or blocked for another reason. Most of them were already blocked by cooldown, slots or expiry; only the traded ones change results.

**The price rule alone** (`'symbol'` vs stored), for the six runs it changes:

| Run    | What the old engine traded                                                      | Trades    | Expectancy        | PF(R)       | 1-is        |
| ------ | ------------------------------------------------------------------------------- | --------- | ----------------- | ----------- | ----------- |
| R-0003 | 3 shorts with target < 0 (2020-03-13), all stopped out                          | 1971→1979 | −0.393R → −0.392R | 0.61 → 0.61 | n/a (expl.) |
| R-0004 | same as R-0003                                                                  | 1971→1979 | −0.393R → −0.392R | 0.61 → 0.61 | fail → fail |
| R-0005 | 1 long with stop < 0 (LINK 2020-03-16, +7.78R)                                  | 55→55     | +4.994R → +5.011R | 10.95→10.98 | fail → fail |
| R-0010 | 1 short with target < 0 holding a slot to the run's end (LTC 2021-05-21)        | 233→251   | +0.091R → +0.098R | 1.12 → 1.13 | fail → fail |
| R-0013 | 4 shorts with target < 0 (one held to the end)                                  | 321→347   | +0.097R → +0.111R | 1.13 → 1.15 | fail → fail |
| R-0020 | 2 longs with stop < 0 (LINK 2020-03-18 +8.31R; LUNA 2022-05-13 held to the end) | 85→90     | +1.413R → +1.302R | 4.44 → 3.99 | fail → fail |

**The random slot order** (seed 1 is the new default; the bracket gives the range over seeds 1–6, all with the price rule):

| Run    | Slot + notional blocks (share of signals) | Trades: stored → seed 1 [1–6] | Expectancy: stored → seed 1 [1–6]     | PF(R): stored → seed 1 [1–6] | Top symbol share of net R: stored → seed 1 [1–6] | 1-is passes |
| ------ | ----------------------------------------- | ----------------------------- | ------------------------------------- | ---------------------------- | ------------------------------------------------ | ----------- |
| R-0001 | 0 + 0 (0.0%)                              | 14 → 14 [14]                  | +3.119R → +3.119R [+3.119R]           | 6.28 → 6.28 [6.28]           | 100% → 100% [100%]                               | n/a         |
| R-0002 | 0 + 0 (0.0%)                              | 14 → 14 [14]                  | +0.727R → +0.727R [+0.727R]           | 2.79 → 2.79 [2.79]           | 100% → 100% [100%]                               | n/a         |
| R-0003 | 215 + 424 (23.3%)                         | 1971 → 1975 [1969 … 1980]     | −0.393R → −0.394R [−0.398R … −0.380R] | 0.61 → 0.61 [0.61 … 0.63]    | – (no net profit)                                | 0/6         |
| R-0004 | 215 + 424 (23.3%)                         | 1971 → 1975 [1969 … 1980]     | −0.393R → −0.394R [−0.398R … −0.380R] | 0.61 → 0.61 [0.61 … 0.63]    | – (no net profit)                                | 0/6         |
| R-0005 | 1900 + 0 (93.8%)                          | 55 → 61 [54 … 61]             | +4.994R → +3.735R [+3.735R … +6.273R] | 10.95 → 8.77 [8.77 … 14.13]  | 46.1% → 55.6% [35.4% … 55.6%]                    | 0/6         |
| R-0006 | 31 + 0 (21.4%)                            | 104 → 106 [104 … 107]         | +0.550R → +0.524R [+0.507R … +0.559R] | 2.43 → 2.32 [2.26 … 2.47]    | 30.8% → 32.1% [29.4% … 32.5%]                    | 0/6         |
| R-0007 | 2461 + 624 (23.9%)                        | 2945 → 2954 [2900 … 2977]     | −0.129R → −0.200R [−0.226R … −0.109R] | 0.82 → 0.73 [0.70 … 0.85]    | – (no net profit)                                | 0/6         |
| R-0008 | 6 + 0 (3.8%)                              | 149 → 149 [149]               | −0.190R → −0.190R [−0.190R]           | 0.65 → 0.65 [0.65]           | – (no net profit)                                | 0/6         |
| R-0009 | 0 + 0 (0.0%)                              | 85 → 85 [85]                  | −0.102R → −0.102R [−0.102R]           | 0.87 → 0.87 [0.87]           | – (no net profit)                                | 0/6         |
| R-0010 | 1 + 0 (0.4%)                              | 233 → 251 [251 … 253]         | +0.091R → +0.098R [+0.088R … +0.098R] | 1.12 → 1.13 [1.12 … 1.13]    | 64.8% → 55.9% [55.9% … 61.2%]                    | 0/6         |
| R-0011 | 0 + 0 (0.0%)                              | 25 → 25 [25]                  | +0.070R → +0.070R [+0.070R]           | 1.09 → 1.09 [1.09]           | 221.3% → 221.3% [221.3%]                         | 0/6         |
| R-0012 | 2 + 0 (0.2%)                              | 187 → 187 [187]               | +0.096R → +0.096R [+0.096R]           | 1.12 → 1.12 [1.12]           | 127.5% → 127.5% [127.5%]                         | 0/6         |
| R-0013 | 16 + 0 (4.3%)                             | 321 → 346 [340 … 347]         | +0.097R → +0.091R [+0.074R … +0.111R] | 1.13 → 1.12 [1.10 … 1.15]    | 70.4% → 81.1% [61.4% … 81.2%]                    | 0/6         |
| R-0014 | 0 + 0 (0.0%)                              | 66 → 66 [66]                  | −0.041R → −0.041R [−0.041R]           | 0.95 → 0.95 [0.95]           | – (no net profit)                                | 0/6         |
| R-0015 | 3 + 13 (3.1%)                             | 490 → 490 [490 … 493]         | +0.014R → +0.022R [+0.012R … +0.034R] | 1.02 → 1.03 [1.01 … 1.04]    | 696.7% → 433.6% [282.1% … 821.8%]                | 0/6         |
| R-0016 | 223 + 1873 (26.9%)                        | 4795 → 4826 [4791 … 4826]     | −0.196R → −0.187R [−0.196R … −0.187R] | 0.76 → 0.77 [0.76 … 0.77]    | – (no net profit)                                | 0/6         |
| R-0017 | 132 + 0 (6.3%)                            | 1681 → 1664 [1664 … 1671]     | +0.012R → +0.008R [+0.002R … +0.011R] | 1.06 → 1.04 [1.01 … 1.06]    | 39.4% → 55.0% [38.2% … 213.5%]                   | 0/6         |
| R-0018 | 1 + 0 (0.9%)                              | 104 → 104 [104]               | −0.140R → −0.140R [−0.140R … −0.139R] | 0.53 → 0.53 [0.53]           | – (no net profit)                                | 0/6         |
| R-0019 | 0 + 738 (3.2%)                            | 6776 → 6774 [6747 … 6776]     | −1.793R → −1.787R [−1.790R … −1.778R] | 0.06 → 0.06 [0.06]           | – (no net profit)                                | 0/6         |
| R-0020 | 14912 + 0 (98.5%)                         | 85 → 92 [81 … 96]             | +1.413R → +1.190R [+0.973R … +2.338R] | 4.44 → 3.98 [3.35 … 6.52]    | 47.0% → 50.9% [31.4% … 63.0%]                    | 0/6         |
| R-0021 | 315 + 0 (59.4%)                           | 189 → 186 [178 … 186]         | +0.212R → +0.230R [+0.228R … +0.303R] | 1.42 → 1.46 [1.46 … 1.64]    | 33.1% → 30.5% [25.8% … 37.2%]                    | 0/6         |

A share above 100% means the top symbol earned more than the net total, because other symbols lost.

**Verdicts: none can flip.**

- Every validation (R-0004 … R-0021) was stored as FAIL with `1-is` among its blocking gates.
- `1-is` still fails in all 7 reruns of each: `'symbol'` with the price rule, and 6 random seeds. The verdict therefore stays FAIL whatever the other gates would do (they were not rerun).
- The closest cases:
  - R-0013 (F5) reaches +0.111R expectancy under `'symbol'` with the price rule and under seed 4. That clears the +0.10R bar, but PF(R) of 1.15 stays below 1.25 and the top symbol's share stays above 40%.
  - R-0005 and R-0020 (BASE-3) pass the symbol-share check under 1 and 2 seeds respectively, but have 54–96 trades against the 200 required.
  - R-0010 (F1) under the price rule also drops from 3 to 2 positive years.
- R-0001 … R-0003 are exploratory runs and have no verdict.

### Notes

- **Last-bit differences.** Runs without any slot or notional block, such as R-0009 and R-0014, have the same trades under `'random'`. Their metrics still differ in the last bits of floating-point sums (expectancy CI, Sharpe, Sortino). Trades that close in the same step are recorded in feed order, and the equity mark sums positions in a different order. This is why only R-0001, R-0002 and R-0011 reproduce bit for bit under `'random'`.
- **Same-bar interleaving.** Within one step, a later-fed symbol's entry fill at the open can use headroom (or a slot) freed by an earlier-fed symbol's exit at the close of the same bar, which in real time had not happened yet. Likewise, a slot freed by a symbol's exit can only go to that symbol or to symbols fed after it. The random order makes these effects fair across symbols but does not remove them. They are known and left as they are.
- **Tests.** The revision is covered by tests in four files:
  - `src/engine/slot-order.test.ts`: ordering determinism and fairness; a golden fingerprint of a contended run made with the pre-revision engine, which `'symbol'` and a missing field reproduce; no lookahead.
  - `src/engine/price-validity.test.ts`: the price rules.
  - `src/paper/bot.test.ts`: backtest ↔ paper parity under contention; restoring a pre-revision snapshot.
  - `src/validate/slot-order-gate.test.ts`: the gate, with a skip case and a K = 5 case.
