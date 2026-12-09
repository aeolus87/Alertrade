# Price Action Trading Secrets — strategy extraction

> Source: Rayner Teo, _Price Action Trading Secrets: Trading Strategies, Tools and Techniques_ (2020, 137-page PDF; printed page numbers = PDF page numbers). This is a spec for backtestable rule cards, not a summary. Anything marked **(our interpretation)** is our own choice, not the author's.

## Overview

- This is a discretionary price-action primer, not a system book. Every setup follows the same four-step chain: **market structure** (what to do) → **area of value** (where) → **entry trigger** (when) → **exits**. The book packages this as the **MAEE** formula (reversals) and the **MBEE** formula (breakouts from a _buildup_), plus a journaling loop (DERR).
- Worldview: price comes first and indicators are filters only. An edge shows up only over at least 100 trades. You survive by risking at most 1% per trade, with the stop placed 1 ATR beyond the structure that invalidates the trade. The author admits the method is subjective and that price action is very hard to backtest honestly.
- Markets and timeframes: mostly **daily FX** (majors and crosses). Also commodities (Copper 8H, WTI, Brent, Gold), the S&P 500, T-Bond futures, US stocks (Russell 1000) and **Bitcoin daily**. Lower timeframes (1H/4H/8H) are used only to time entries under a daily bias.
- The book gives few explicit numbers: 1 ATR stop buffer, 1.5 ATR rejection candle, 3 ATR trailing stop, 20-period ATR, 20/50/200 MAs, 38/50/62% pullback depths, at least 300 bars for drawing S/R, 1% risk, at most 50% off at the first target, and a minimum of 0.8R to the first obstacle. Every other number below is ours.
- Mapping to crypto **(our interpretation)**: daily means the UTC 00:00 candle, and five months means about 150 daily bars. MA and ATR lengths are bar counts, so they carry over to any timeframe.

## Shared definitions

### D1 — Candle primitives

- `R = H − L`, `Body = |C − O|`, `UW = H − max(O,C)`, `LW = min(O,C) − L`, `CLV = (C − L) / R`. Skip bars with `R = 0`.
- **ATR:** Wilder ATR, **period 20**, the book's only explicit setting (p. 109). The codebase default is 14, so sweep it. Read the ATR on the signal bar's close, on the timeframe where the level or setup was found.
- **MA:** **SMA of closes**. The book defines the 200-day MA as the average close. It never says EMA; sweep EMA as a variant.

### D2 — Swings, trend, retracement

- **Swing(k):** fractal high or low with `k` bars on each side, i.e. `findSwingPoints(candles, k)`. Use k=3 for minor swings and k=5 for major ones **(our interpretation)**; the book says picking swings takes discretion (p. 76). A swing at bar `i` only exists from bar `i+k` onward. Never use it earlier.
- **Trend (structure):** up = the last two confirmed swing highs are rising **and** the last two swing lows are rising (`detectTrend`). Down is the mirror. Anything else is ranging.
- **Retracement (uptrend):** impulse from swing low `A` to swing high `B`, then pullback low `C` (lowest low since `B`). `Retr = (B − C) / (B − A)`. Mirror it for downtrends.
- **Trend class** (pp. 103–104). Test in this order:
  - **Strong:** `Retr ≤ 0.382` and `C ≥ SMA20 − 0.5·ATR`. Optional: at least 80% of the last 30 closes are above SMA20 (the S&P example, p. 125) **(our interpretation)**.
  - **Healthy:** `Retr ≤ 0.50` and `C` within 1·ATR of SMA50.
  - **Weak:** `Retr ≥ 0.618`, with the pullback finding buyers near SMA200 or a support zone.
  - **Gap:** the book leaves 0.50–0.618 undefined. We treat it as weak **(our interpretation)**. The MA conditions are optional; sweep `requireMaTouch`.
- **PriorMove(n=5)** (the book requires a prior decline or advance): the pattern's extreme is the lowest low (or highest high) of the last `n + patternLength` bars **(our interpretation)**.

### D3 — Candlestick triggers (the book's recognition rules made numeric)

| Pattern                | Rule (bullish; bearish is the mirror)                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| Hammer / Shooting star | `CLV ≥ 0.75` (book: close in the top quarter); `LW ≥ 2·Body` (book: about 2–3×); `UW ≤ 0.10·R` **(our interpretation of a negligible upper wick)**. A bullish close is not in the book's checklist but is implied by its explanation; sweep `requireBullClose`.                                                                           |
| Engulfing              | Bar 1 bearish, bar 2 bullish, bar 2's body covers bar 1's: `O2 ≤ C1 + ε` and `C2 ≥ O1`, with `ε = 0.05·ATR`, because 24/7 crypto rarely gaps **(our interpretation)**. **Strict variant:** `C2 > H1`. The book's explanation says the close clears the prior high, which contradicts its own checklist; sweep `engulfMode: body \| high`. |
| Piercing / Dark cloud  | Bar 1 bearish, bar 2 bullish, `(O1+C1)/2 < C2 < O1`. No gap required. The book rates it weaker than engulfing.                                                                                                                                                                                                                            |
| Tweezer bottom / top   | Bar 1 rejects lows: `LW1 ≥ 0.5·R1`. Bar 2 re-tests: `                                                                                                                                                                                                                                                                                     | L2 − L1 | ≤ 0.1·ATR`, then `C2 > O2`and`C2 > C1` **(our interpretation of the book's rejection and higher-close wording)**. |
| Morning / Evening star | Bar 1 bearish with `Body1 ≥ 0.5·ATR`; bar 2 small: `R2 ≤ 0.5·R1`; bar 3 `C3 > O3` and `C3 > (O1+C1)/2`. The book states only the midpoint rule; the other thresholds are ours.                                                                                                                                                            |

- **T_bull** = {Hammer, Bull engulfing, Piercing, Tweezer bottom, Morning star}. **T_bear** is the mirror set.
- **Control read** (the book's close-location test, p. 63): `CLV ≥ 0.75` means buyers are in control and `CLV ≤ 0.25` means sellers are **(our interpretation of closing near the extremes)**.
- **StrengthBar** (p. 64): `R_t ≥ 2 × mean(R_{t−5..t−1})`. The 2× multiple is the book's; the 5-bar window is ours.
- **StrongRejection** (MAEE bonus tip 2, p. 86): `R ≥ 1.5·ATR` (book) and `CLV ≥ 0.75` for longs or `≤ 0.25` for shorts (CLV threshold ours).
- **Alternative triggers the book explicitly allows** (p. 83): a higher close (`C_t > C_{t−1}`) and RSI(14) crossing above 30 (below 70 for shorts).

### D4 — Areas of value

- **Zone (S/R)** (pp. 40–43): drawn on at least 300 bars.
  - Build: cluster Swing(5) prices that sit within `0.5·ATR` of each other, or reuse `clusterSwingsIntoZones` with its 0.3% rule. Keep clusters with at least 2 swings. The zone runs from the cluster's min to its max, padded to at least `0.25·ATR` wide **(our interpretation)**.
  - The book's guidance: draw only the obvious levels, nudge them to collect the most touches, and treat them as areas.
- **Flip** (p. 43): a zone switches role after a close beyond it by at least `0.25·ATR` **(our interpretation of the threshold)**.
- **AtZone (support):**
  - Pattern low `≤ Z.high + 0.25·ATR`.
  - Pattern low `≥ Z.low − 1·ATR` (it did not blow through).
  - Signal close `≥ Z.low`.
  - Resistance is the mirror **(our interpretation)**.
- **AtMA(n):** `L ≤ SMAn + 0.25·ATR` and `C ≥ SMAn − 0.5·ATR`. SMA20, 50 and 200 match strong, healthy and weak trends **(our interpretation of the book's MA-support wording)**.
- **Trendlines and channels:** the book lists them as areas of value but gives no anchoring rule. They are excluded here (see Discretionary).
- **SignificantZone** (bonus tip 3, p. 87). Any of the following **(our interpretation)**:
  - the zone holds the high or low of the window (multi-year if the history exists);
  - it has gone untested for at least 100 bars;
  - its last reaction travelled at least 3·ATR within 10 bars.
- **ZoneFatigue** (p. 42): at least 3 separate tests in the last 50 bars marks the zone as weakened, so don't fade it. A separate test is a touch after at least 3 bars outside the zone. The book says frequent re-tests weaken a level; the counts are ours.
- **PowerMove into zone** (bonus tip 1, p. 85): over the 5 bars before the trigger, at least 4 close in the direction of the move, the mean body is at least `0.6·ATR`, and the net move is at least `2.5·ATR` **(our interpretation of large-bodied candles arriving without a pullback)**.
- **NearestObstacle:** the nearest opposing zone edge or confirmed Swing(3) level beyond the entry, in the direction of the trade. `RewardToObstacle = |obstacle − entry| / |entry − stop|`.

### D5 — Buildup (MBEE, pp. 87–93)

- **Box:** the last `N` bars (default 10).
  - `maxH − minL ≤ 1.5·ATR`.
  - `mean(R) ≤ 0.75·ATR`.
  - The book only describes a run of narrow-range candles and admits it has no fixed length; all thresholds are ours.
- **Location (long):**
  - Box high `≥ Z.low − 0.5·ATR` of a resistance zone.
  - No close above `Z.high` yet.
  - Shorts are the mirror at support.
- **Ascending-triangle variant:** at least 2 rising Swing(2) lows within at most 30 bars, with every high `≤ Z.high + 0.25·ATR`.
- **20-MA catch-up** (bonus tip 2): long when `SMA20 ≥ box.low − 0.25·ATR`; short when `SMA20 ≤ box.high + 0.25·ATR` (tolerance ours).
- **Tightness** = box height / ATR. Lower is better (bonus tip 3). A loose box with clear internal swings is rejected by the height cap.

### D6 — Stops, targets and trailing exits

- **Initial stop:** 1·ATR beyond the level that invalidates the setup (pp. 69–70). Never place it exactly at the level, to avoid stop runs.
  - The examples anchor on the zone extreme in some places and the signal-bar extreme in others, so sweep `stopAnchor: zone | signal | farther`. Default `farther`, i.e. beyond both.
- **X-SWING / X-ZONE:** fixed target at the nearest confirmed swing or opposing zone, pulled in by `0.1·ATR` (the book says to aim slightly before the level, p. 121).
- **TR-ATR(m):** `stop = max(prevStop, highestClose_sinceEntry − m·ATR)` for longs, with m = 3 as in the examples (pp. 118, 120). The book doesn't define the formula (it points to a bonus video); this is ours.
- **TR-SWING:** exit when a close is below the last confirmed Swing(3) low by more than 1·ATR (p. 76).
- **TR-MA(n):** exit on a close below SMA(n). Use 100 for medium-term, 200 for long-term and 300 for longer trends (pp. 75–76).
- **TR-PREVBAR:** exit when a close is below the previous bar's low (longs) or above the previous bar's high (shorts) (pp. 85, 123).
- **TR-PCT(p):** `stop = highestHigh_sinceEntry × (1 − p)` (p. 95).
- **HYBRID:** take at most 50% at the first target and run the rest on a trailing method (pp. 76–77, 121).

### D7 — Backtest conventions (our interpretation)

- Signals use closed bars only. A next-candle entry fills at the next bar's open.
- Stop-entry orders fill when the bar trades through the order price, at `max(order, open)` for buys (worse fill on a gap).
- If the stop and the target both sit inside one bar, assume the stop was hit first.
- Higher-timeframe values come from closed higher-timeframe candles only.
- Subtract commission and slippage. The book's expectancy formula does too.

## Strategy cards

### PA-01 — MAEE trend-pullback reversal at S/R

- **Source:** Trading Formulas → MAEE formula, Examples 1 and 3, bonus tips 1–3; Trading Examples → EURCAD daily. pp. 81–87, 121.
- **Style:** trend-continuation
- **Timeframes / markets in source:** Daily FX (GBPUSD, AUDJPY, EURCAD).
- **Testability:** B
- **Context filter:**
  - Shorts: stage = declining (PA-15), or swing trend down (LH+LL), and price has pulled back up into a resistance zone. Longs are the mirror: advancing stage or uptrend, pulling back into support.
  - Optional quality filters: PowerMove into the zone, SignificantZone, and not ZoneFatigue.
- **Setup:** a T_bear pattern that satisfies AtZone(resistance). Optional: the signal bar is also a StrongRejection.
- **Entry trigger:** market order at the next bar's open.
- **Stop loss:** `max(Z.high, pattern high) + 1·ATR`.
- **Exit / target:** X-SWING at the nearest confirmed swing low. With two targets (EURCAD), T1 = nearest swing low and T2 = the next one.
- **Trade management:**
  - Optional split: 50% off at T1, the rest at T2. The book wants at least 50% kept for T2.
  - Breakeven moves: none stated.
  - If the trend class is weak, use fixed targets only (no trailing). The book says a trailing stop gives back too much in steep pullbacks.
- **Our interpretation:**
  - AtZone tolerances and the pattern thresholds in D3/D4.
  - Next-open entry is taken from the Trading Examples chapter. The MAEE examples don't state the order type.
  - Trades whose RewardToObstacle is below 0.8 are skipped (F3).
- **Parameters to sweep:** `atrPeriod: 20 [10–30]`, `stopAtrMult: 1.0 [0.5–2.0]`, `zoneTolAtr: 0.25 [0–0.5]`, `swingK: 3 [2–5]`, `minRewardToObstacle: 0.8 [0.8–2.0]`, `requireStrongRejection: false [false–true]`, `strongRejAtr: 1.5 [1.0–2.0]`, `partialAtT1: 0.5 [0–0.5]`, `engulfMode: body [body–high]`
- **Data needed:** OHLCV (volume unused). **Reuses:** `findSwingPoints`/`detectTrend` (market.ts), S/R zones (market-zones.ts), `atrSeries` (indicators.ts). **Missing:** candlestick pattern detector, SMA (for the PA-15 stage filter), a next-open fill model in the backtester.
- **Source's claims:** no numbers. MAEE Examples 1 and 3 are both drawn reaching their targets.

### PA-02 — MAEE range-edge reversal (accumulation / distribution / range)

- **Source:** Market Structure → what to do in each stage (p. 36); MAEE Example 2, Copper 8H (pp. 82–83); higher-timeframe management (pp. 113–114).
- **Style:** range
- **Timeframes / markets in source:** Copper 8H. The stage concepts are stated for daily.
- **Testability:** B
- **Context filter:**
  - Longs: stage = accumulation (PA-15) or swing trend ranging, with price at the range's **support** zone (the lower boundary).
  - Shorts: distribution, at range resistance.
  - Optional: PowerMove into the zone (in the Copper example price fell hard into support).
- **Setup:** a T_bull pattern that satisfies AtZone(support). Optional StrongRejection.
- **Entry trigger:** next bar's open.
- **Stop loss:** `min(Z.low, pattern low) − 1·ATR`. The Copper example puts it 1 ATR under the hammer's low.
- **Exit / target:** X-SWING at the nearest swing high inside the range (Copper's 2.720).
- **Trade management:** in accumulation, the book suggests HYBRID: half off at range resistance, the rest trailed in case the range breaks upward (p. 114).
- **Our interpretation:**
  - The short side is mirrored by us. The book only spells out buying near support in accumulation.
  - The range boundaries are the nearest support and resistance zones above and below price.
  - The trailing method for the remainder is unspecified; we default to TR-ATR(3).
- **Parameters to sweep:** `stopAtrMult: 1.0 [0.5–2.0]`, `zoneTolAtr: 0.25 [0–0.5]`, `requirePowerMove: false [false–true]`, `hybrid: true [false–true]`, `trailAtr: 3 [2–4]`, `minRewardToObstacle: 0.8 [0.8–2.0]`
- **Data needed:** OHLCV. **Reuses:** zones, swings, ATR. **Missing:** candlestick detector, SMA200 (stage), stage classifier.
- **Source's claims:** none quantitative. The Copper example is drawn **stopped out**: price kept falling through support after the hammer. It is the one losing trade shown in the book, and it is exactly the hard drop into support that bonus tip 1 later calls favourable. That makes `requirePowerMove` a priority hypothesis to test.

### PA-03 — Counter-trend rejection at a swing low or high

- **Source:** Trading Examples → GBPUSD daily, titled as a breakout but actually a counter-trend reversal, p. 123; stop-hunt section, pp. 68–69.
- **Style:** reversal
- **Timeframes / markets in source:** GBPUSD daily.
- **Testability:** B
- **Context filter:**
  - Longs: stage declining, or swing trend down.
  - Price makes a direct move into the most recent confirmed swing low. The signal bar's low is within `±0.5·ATR` of that swing low, or below it.
  - Shorts are the mirror at a swing high in an uptrend.
- **Setup:** a Hammer, or any StrongRejection bar with `CLV ≥ 0.75`, at that swing low.
- **Entry trigger:** next bar's open.
- **Stop loss:** signal low − 1·ATR.
- **Exit / target:** X-SWING, placed just before the most recent confirmed swing high.
- **Trade management:** TR-PREVBAR. Exit on the first close below the prior bar's low, even if neither the stop nor the target has been hit. This rule is stated explicitly.
- **Our interpretation:**
  - What counts as a direct move into the swing low: ±0.5·ATR, or optionally also requiring PowerMove.
  - TR-PREVBAR starts checking on the first full bar after entry.
- **Parameters to sweep:** `swingProximityAtr: 0.5 [0.25–1.0]`, `stopAtrMult: 1.0 [0.5–2.0]`, `prevBarTrail: true [false–true]`, `minRewardToObstacle: 0.8 [0.8–2.0]`
- **Data needed:** OHLCV. **Reuses:** swings, trend, ATR, `findLiquidityLevels` (liquidity.ts; equal lows act as the swing-low pool). **Missing:** hammer detector.
- **Source's claims:** none. The outcome isn't revealed, but the chart shows the target being reached.

### PA-04 — False break of S/R (trapped breakout traders)

- **Source:** Trading Examples → WTI daily, p. 122; stop-hunt section, pp. 68–69; MAEE bonus tip 3 (trapped breakout traders at significant levels), p. 87.
- **Style:** reversal
- **Timeframes / markets in source:** WTI crude, daily.
- **Testability:** B
- **Context filter:** a range market (swing trend ranging, or stage accumulation/distribution), and a PowerMove into a support zone. Shorts are the mirror at resistance.
- **Setup:** the signal bar trades below support, `L < Z.low − 0.1·ATR`, but closes back above it, `C ≥ Z.low`, near the bar's high, `CLV ≥ 0.75`. The book's chart labels the same bar a bullish engulfing, so either trigger qualifies.
- **Entry trigger:** next bar's open.
- **Stop loss:** signal low − 1·ATR.
- **Exit / target:** T1 and T2 at the next two resistance zones above (WTI 58 and 63).
- **Trade management:** the book deliberately leaves this open. It asks the reader what to do if price stalls just short of T1: breakeven, partial exit or hold. Treat it as a sweep.
- **Our interpretation:**
  - The 0.1·ATR minimum pierce and the CLV threshold.
  - Allow the reclaim to take up to 1–3 bars (one bar in the example).
  - Partial exit at T1 by default.
- **Parameters to sweep:** `minPierceAtr: 0.1 [0–0.5]`, `maxPierceAtr: 1.0 [0.5–1.5]`, `reclaimBars: 1 [1–3]`, `clvMin: 0.75 [0.6–0.9]`, `requirePowerMove: true [false–true]`, `breakevenAtT1Frac: none [none, 0.8–1.0]`, `partialAtT1: 0.5 [0–0.5]`
- **Data needed:** OHLCV. **Reuses:** zones, `findLiquidityLevels` (a sweep of equal lows is the same idea), ATR, `detectStructureEvents` (to exclude genuine BOS closes). **Missing:** PowerMove detector, range classifier.
- **Source's claims:** none. The trapped-trader and stop-hunt story is a narrative, not evidence.

### PA-05 — MTF MAEE: daily area of value, 4H structure-break entry

- **Source:** MAEE variation, Examples 4-1, 4-2 and 4-3 (NZDUSD daily + 4H), pp. 83–85.
- **Style:** trend-continuation
- **Timeframes / markets in source:** NZDUSD, daily bias with 4H entry.
- **Testability:** B
- **Context filter:** higher timeframe (1D) stage declining, and HTF price within a resistance zone after a pullback. Longs are the mirror.
- **Setup:** on the lower timeframe (4H), after a swing high `H0` inside the HTF zone:
  - a swing low `L1` forms,
  - then a lower high `H1 < H0`,
  - all as confirmed Swing(3) points.
- **Entry trigger:** sell-stop one tick below `L1` (the book's break of the swing low).
- **Stop loss:** HTF zone high + 1·HTF ATR. The book puts it 1 ATR above resistance.
- **Exit / target:** either X-SWING at the nearest HTF swing low, or TR-PREVBAR on the **daily** chart: exit on a daily close above the previous daily high (Example 4-3).
- **Trade management:** none beyond the trailing option.
- **Our interpretation:**
  - Read as a 1-2-3 top pattern.
  - Cancel the sell-stop if price closes above `H1` first, or after 10 LTF bars.
  - The swing size for the LTF structure.
- **Parameters to sweep:** `ltfSwingK: 3 [2–5]`, `orderExpiryBars: 10 [5–30]`, `stopAtrMult: 1.0 [0.5–2.0]`, `exitMode: prevDayBar [swingTarget–prevDayBar]`, `htf/ltf: 1d/4h [1d/4h, 1d/1h, 4h/1h]`
- **Data needed:** OHLCV on two timeframes. **Reuses:** `analyzeMtfStructure` (1D/4H/1H zones and trends), swings, `detectStructureEvents` (the LTF break of L1 is a BOS). **Missing:** stage classifier (SMA200), stop-order fills, HTF/LTF alignment without look-ahead.
- **Source's claims:** none.

### PA-06 — MBEE buildup breakout at a level

- **Source:** Trading Formulas → MBEE formula, Examples 1–3, bonus tips 1–3 (pp. 87–93); Trading Examples → NZDJPY daily, Bitcoin daily (pp. 118, 120); volatility cycles (pp. 114–115).
- **Style:** breakout
- **Timeframes / markets in source:** Daily USDCNH, Bitcoin, USDCAD, NZDJPY. EURGBP is the counter-example.
- **Testability:** B
- **Context filter:**
  - Longs: stage accumulation or advancing.
  - Shorts: distribution or declining.
  - NearestObstacle beyond the level must give `RewardToObstacle ≥ 0.8`. The book's example of trading into nearby opposing levels works out to about 0.3R.
- **Setup:**
  - An active Buildup (D5) at an unbroken resistance zone, either a box or an ascending triangle.
  - 20-MA catch-up satisfied.
  - Optional: tighter boxes ranked first.
- **Entry trigger:** buy-stop at `max(box.high, Z.high) + 1 tick`. The MBEE examples never enter ahead of the break; PA-08 is the exception.
- **Stop loss:** `box.low − 1·ATR`. For the ascending triangle: last minor swing low − 1·ATR.
- **Exit / target:** TR-ATR(3), which the NZDJPY and Bitcoin examples use. Alternative: X-ZONE at the next major opposing level.
- **Trade management:** the trail only kicks in once the trade moves in favour. With the D6 formula, the trail replaces the initial stop once price has moved far enough.
- **Our interpretation:**
  - All buildup thresholds (D5).
  - The order is cancelled if a close lands below `box.low` or after 10 bars untriggered.
  - Tick size comes from exchange metadata.
- **Parameters to sweep:** `boxBars: 10 [5–20]`, `boxHeightAtr: 1.5 [0.75–2.5]`, `boxMeanRangeAtr: 0.75 [0.5–1.0]`, `levelProximityAtr: 0.5 [0.25–1.0]`, `maCatchupTolAtr: 0.25 [0–0.5]`, `requireMaCatchup: true [false–true]`, `stopAtrMult: 1.0 [0.5–2.0]`, `trailAtr: 3 [2–5]`, `orderExpiryBars: 10 [3–20]`
- **Data needed:** OHLCV. **Reuses:** zones (market-zones.ts), ATR, swings, `analyzeVolume` (optional, not in the book). **Missing:** SMA20, buildup detector, ascending-triangle detector, stop-order fills, ATR trailing stop.
- **Source's claims:**
  - Tighter buildups give stronger breakouts.
  - The best buildups are said to come when the 20 MA catches up. This comes from reviewing the author's own past trades; no sample size or statistics are given.
  - Low-volatility entries can offer "1:5 or more".
  - Trend riding wins 30–45% of the time with average wins 2–3× average losses (p. 75).
  - None of this is evidenced.

### PA-07 — Post-breakout buildup on the flipped level

- **Source:** MBEE variation, Example 4 (EURUSD daily), pp. 90–91; Trading Examples → EURNZD daily (p. 119), Gold daily scenario 2 (p. 127).
- **Style:** breakout
- **Timeframes / markets in source:** Daily EURUSD, EURNZD (short), Gold.
- **Testability:** B
- **Context filter:**
  - Within the last 20 bars, a close beyond a zone by at least 0.25·ATR (a Flip).
  - For shorts, the old support is now resistance (EURNZD), even inside a larger range.
  - RewardToObstacle ≥ 0.8.
- **Setup:**
  - A Buildup forms on the flipped level. For longs, `box.low ≥ Z.low − 0.5·ATR`, i.e. it holds the old resistance.
  - The 20-MA catch-up is required. Gold: wait for the MA rather than buying early.
- **Entry trigger:** buy-stop above `box.high`, or sell-stop below `box.low` (shorts).
- **Stop loss:** opposite box extreme ± 1·ATR.
- **Exit / target:** TR-ATR(3) to ride the trend, or X-SWING at the next major swing (EURNZD's 1.6600).
- **Trade management:** none stated.
- **Our interpretation:**
  - The 20-bar window after the flip.
  - Box location tolerance.
  - The trailing method; the book leaves it to the reader.
- **Parameters to sweep:** `flipLookbackBars: 20 [5–40]`, `boxBars: 8 [5–20]`, `boxHeightAtr: 1.5 [0.75–2.5]`, `stopAtrMult: 1.0 [0.5–2.0]`, `exitMode: trailAtr3 [trailAtr3–swingTarget]`
- **Data needed:** OHLCV. **Reuses:** zones, `detectStructureEvents` (BOS marks the flip), ATR. **Missing:** SMA20, buildup detector, stop-order fills.
- **Source's claims:** none.

### PA-08 — Pre-breakout: LTF rejection inside an HTF buildup

- **Source:** Advanced Techniques → pre-breakout technique, pp. 102–103. Also recommended for pullbacks in strong trends, p. 104.
- **Style:** breakout (anticipatory)
- **Timeframes / markets in source:** Brent crude, daily buildup with a 1H trigger. The example is the **bearish** mirror: shooting star plus bearish engulfing at the box high.
- **Testability:** B
- **Context filter:** a PA-06 Buildup is active and unbroken on the HTF, with a bullish bias (box under resistance in accumulation or advancing).
- **Setup:** an LTF bar tests the box floor, `L_ltf ≤ box.low + 0.1·ATR_htf`, and completes a T_bull pattern or StrongRejection on the LTF.
- **Entry trigger:** next LTF bar's open.
- **Stop loss:** **not stated.** We use `box.low − 1·ATR_htf`, consistent with MBEE. Alternative: LTF signal low − 1·ATR_ltf.
- **Exit / target:** a trailing stop meant to catch the breakout (method unstated). We use TR-ATR(3) on the HTF.
- **Trade management:** none stated.
- **Our interpretation:**
  - Stop, trail method and LTF tolerance.
  - Optional time stop: exit if no HTF close above the box within 10 HTF bars.
- **Parameters to sweep:** `htf/ltf: 1d/1h [1d/1h, 1d/4h, 4h/15m]`, `floorTolAtrHtf: 0.1 [0–0.3]`, `stopMode: boxLow [boxLow–ltfSignal]`, `trailAtr: 3 [2–4]`, `timeStopHtfBars: 10 [off, 5–20]`
- **Data needed:** OHLCV on two timeframes. **Reuses:** MTF zones, ATR. **Missing:** buildup detector, candlestick detector, MTF event alignment.
- **Source's claims:** the author says he found it while reviewing his breakout trades. No statistics.

### PA-09 — Strong-trend swing-high breakout

- **Source:** Advanced Techniques → trend types, pp. 103–104 (the strong-trend chart caption).
- **Style:** trend-continuation
- **Timeframes / markets in source:** one FX chart (USD/ZAR).
- **Testability:** B. Borderline C: the book gives only the entry idea, with no stop or exit.
- **Context filter:** trend class = strong (D2), with an uptrend structure.
- **Setup:** a confirmed Swing(3) high `SH` formed after the latest shallow pullback, with price below `SH`.
- **Entry trigger:** buy-stop at `SH + 1 tick`.
- **Stop loss:** not stated. We use pullback low − 1·ATR (the invalidation rule from p. 70).
- **Exit / target:** not stated. We use TR-SWING, since the book suggests holding longer in strong higher-timeframe trends (p. 113). Alternative: TR-ATR(3).
- **Trade management:** none stated.
- **Our interpretation:** stop, exit, swing size, and the requirement that SMA20 held the pullback.
- **Parameters to sweep:** `swingK: 3 [2–5]`, `maxRetr: 0.382 [0.3–0.5]`, `sma20TolAtr: 0.5 [0.25–1.0]`, `stopAtrMult: 1.0 [0.5–2.0]`, `exitMode: trailSwing [trailSwing, trailAtr3, trailSma20]`
- **Data needed:** OHLCV. **Reuses:** swings, trend, ATR, `detectStructureEvents` (the breakout is a BOS). **Missing:** SMA20, retracement and trend-class calculator.
- **Source's claims:** says breakouts are easier than pullback entries in strong trends. Not evidenced.

### PA-10 — MA pullback bounce (healthy trend → SMA50, weak trend → SMA200/support)

- **Source:** Advanced Techniques, pp. 104–106; US T-Bond stay-out (p. 126); EURCAD weak-trend management (p. 121).
- **Style:** trend-continuation
- **Timeframes / markets in source:** Daily EURJPY, AUDJPY (downtrend examples), T-Bond futures.
- **Testability:** B
- **Context filter:**
  - Uptrend structure (shorts mirror).
  - Trend class **healthy**: the area of value is SMA50, or a flipped zone within 1·ATR of SMA50.
  - Trend class **weak**: the area of value is SMA200 or a support zone. No breakout trades in this regime.
- **Setup:** AtMA(50) or AtMA(200)/AtZone, depending on class, followed by a T_bull pattern (the book's bounce).
- **Entry trigger:** next bar's open.
- **Stop loss:** `min(pattern low, MA) − 1·ATR`. The book insists the stop sits below the MA that defines the setup.
- **Exit / target:**
  - Healthy: X-SWING at the prior trend high, or a trailing stop if the higher timeframe is strong.
  - Weak: X-SWING only (capture one swing, no trailing).
- **Trade management:** HYBRID allowed in the healthy regime.
- **Our interpretation:**
  - The AtMA tolerances.
  - Using T_bull as the bounce.
  - The 0.50–0.618 retracement gap is treated as weak.
- **Parameters to sweep:** `maType: SMA [SMA–EMA]`, `healthyMa: 50 [40–60]`, `weakMa: 200 [150–250]`, `maTolAtr: 0.25 [0–0.5]`, `stopAtrMult: 1.0 [0.5–2.0]`, `healthyExit: swing [swing, hybrid, trailAtr3]`
- **Data needed:** OHLCV, at least 250 bars of warm-up. **Reuses:** swings, trend, zones, ATR. **Missing:** SMA50/200, trend-class calculator, candlestick detector.
- **Source's claims:** none quantitative.

### PA-11 — Breakout-retest (S/R flip) entry

- **Source:** S/R chapter → broken support becomes resistance (pp. 43–45); Market Structure → buying the first pullback after a breakout (p. 36); healthy-trend re-test near SMA50 (p. 104); Gold daily scenario 1 (p. 127).
- **Style:** trend-continuation
- **Timeframes / markets in source:** Gold, daily.
- **Testability:** B
- **Context filter:** within the last 20 bars, a close above a resistance zone by at least 0.25·ATR, followed by a move of at least 1·ATR away from the zone. Shorts are the mirror.
- **Setup:** a retest bar with `L ≤ Z.high + 0.25·ATR` and `C ≥ Z.low`, forming T_bull or StrongRejection (the book's bullish rejection).
- **Entry trigger:** next bar's open.
- **Stop loss:** `Z.low − 1·ATR`. The book puts it 1 ATR below the flipped support.
- **Exit / target:** X-SWING at the post-breakout high, or TR-ATR(3) when the stage has just turned advancing. The book prefers trailing at the accumulation-to-advancing transition (p. 120).
- **Trade management:** none stated.
- **Our interpretation:**
  - The breakout close threshold, the minimum move away, and the 20-bar window.
  - The setup is cancelled by a close below `Z.low − 1·ATR` before a trigger appears.
- **Parameters to sweep:** `breakoutCloseAtr: 0.25 [0–0.5]`, `minExcursionAtr: 1.0 [0.5–2.0]`, `retestWindowBars: 20 [5–40]`, `stopAtrMult: 1.0 [0.5–2.0]`, `exitMode: swing [swing–trailAtr3]`
- **Data needed:** OHLCV. **Reuses:** zones, `detectStructureEvents` (BOS for the breakout), ATR, `fvg.ts`/`order-blocks.ts` (optional retest confluence, not in the book). **Missing:** flip tracking on zones, candlestick detector.
- **Source's claims:** none.

### PA-12 — Retracement-expansion exhaustion reversal (hidden strength and weakness)

- **Source:** Advanced Techniques → hidden strength and weakness, pp. 106–109 (NZDCAD daily + 8H; EURUSD 4H illustrations).
- **Style:** reversal
- **Timeframes / markets in source:** NZDCAD, daily context with an 8H entry.
- **Testability:** B. Borderline C: one example, and no stop or target given.
- **Context filter:** an HTF uptrend reaches an HTF resistance zone. The book adds a descending trendline as confluence; we skip it (see Discretionary).
- **Setup:**
  - Split the LTF trend into legs using Swing(3) pivots. Trend legs run low→high; retracement legs run high→low.
  - Compute the mean candle range of each leg.
  - Weakening: the last retracement leg's mean range is at least 1.25× the mean of the previous 2–3 retracement legs, **and** the last trend leg's mean range is at most 0.8× the mean of the previous 2–3 trend legs.
- **Entry trigger:** an LTF close below the most recent LTF support (swing low, or the floor of a buildup at support), then sell at the next open.
- **Stop loss:** not stated. We use the last LTF swing high + 1·ATR_ltf.
- **Exit / target:** not stated. We use X-ZONE at the nearest HTF support.
- **Trade management:** none stated.
- **Our interpretation:** the leg segmentation, the 1.25 and 0.8 thresholds, the stop and the target.
- **Parameters to sweep:** `legSwingK: 3 [2–5]`, `legsCompared: 3 [2–4]`, `retrExpansion: 1.25 [1.1–1.75]`, `trendContraction: 0.8 [0.6–0.95]`, `stopAtrMult: 1.0 [0.5–2.0]`
- **Data needed:** OHLCV on two timeframes. **Reuses:** swings (as zigzag pivots), MTF zones, ATR, `divergence.ts` (RSI divergence is a related exhaustion signal worth A/B testing; not in the book). **Missing:** leg segmentation and per-leg statistics.
- **Source's claims:** says combining this with structure and areas of value finds turning points accurately. No evidence.

### PA-13 — Prior-day high/low stop-and-reverse (trend-behaviour test)

- **Source:** Advanced Techniques → markets differ in behaviour, pp. 109–113. The book credits this system to Andrea Unger.
- **Style:** breakout (always in the market). Also used as a regime filter.
- **Timeframes / markets in source:** GBPUSD and AUDCAD daily. The author says it works on weekly too.
- **Testability:** A
- **Context filter:** none. It runs on the whole history.
- **Setup:** none. Orders are refreshed every bar from the prior bar's high and low.
- **Entry trigger:**
  - Flat or short: buy-stop at the prior day's high.
  - Long: sell-stop at the prior day's low, which closes the long and opens a short.
- **Stop loss:** the opposite stop-and-reverse order.
- **Exit / target:** only by reversal.
- **Trade management:** none.
- **Our interpretation:**
  - First entry: whichever level triggers first. The book starts long.
  - If both levels trade in the same daily bar, use 1H data to sequence them, or assume the adverse order.
  - Fixed notional sizing when used as a classifier.
  - **Filter use:** if the rolling equity slope over the last 250 days is positive, label the symbol trending and prefer trailing exits. If negative, label it mean-reverting and use fixed targets at the prior day's high or low (p. 113).
- **Parameters to sweep:** `barTf: 1d [1d–1w]`, `regimeLookback: 250 [120–500]`, `regimeMetric: equitySlope [equitySlope–sharpe]`, `sameBarRule: adverse [adverse–intrabar1h]`
- **Data needed:** daily OHLC, plus 1H for same-bar sequencing; volume unused. **Reuses:** none besides candles. **Missing:** stop-order fills with reversal, UTC-day aggregation, a per-symbol regime store.
- **Source's claims:** two equity-curve screenshots (GBPUSD rising, AUDCAD falling) with no date range, costs or statistics. The claim that the common markets-trend-30%-of-the-time figure is false rests on these two charts.

### PA-14 — 200-day-high breakout with a 20% trailing stop (trading-plan template)

- **Source:** DERR → developing a trading plan, template example, p. 95.
- **Style:** breakout
- **Timeframes / markets in source:** Russell 1000 stocks, daily.
- **Testability:** A
- **Context filter:** `C > SMA200`.
- **Setup:** today sets a new 200-day high.
- **Entry trigger:** market order at the next bar's open.
- **Stop loss:** `highestHigh_sinceEntry × 0.80`, starting from the signal bar's high.
- **Exit / target:** TR-PCT(20%) only.
- **Trade management:** none. Size each position so a stop-out loses at most 1% of equity. With a ~20% stop, that is roughly 5% of equity in notional per position.
- **Our interpretation:**
  - A new 200-day high means `H ≥ max(H of the prior 200 bars)`; sweep a close-based version.
  - The stop is checked intrabar; sweep a close-only check.
  - Crypto universe: top-N liquid USDT pairs chosen point-in-time, to avoid survivorship bias.
  - Cap on concurrent positions.
- **Parameters to sweep:** `maPeriod: 200 [100–300]`, `highLookback: 200 [50–365]`, `newHighOn: high [high–close]`, `trailPct: 0.20 [0.10–0.40]`, `stopCheck: intrabar [intrabar–close]`, `maxPositions: 10 [5–20]`, `riskPct: 1 [0.25–1]`
- **Data needed:** daily OHLCV for a multi-symbol universe with point-in-time membership. **Reuses:** none besides candles. **Missing:** SMA, rolling N-bar high, a portfolio-level multi-symbol backtester.
- **Source's claims:** none. It is presented as an example of what a plan should look like, not as a tested edge.

### PA-15 — Market-stage classifier (Weinstein/Wyckoff stages)

- **Source:** Market Structure chapter, pp. 31–37; MAEE step 1, p. 81.
- **Style:** filter-only
- **Timeframes / markets in source:** stated for the daily timeframe. It is used as the first gate on every daily example.
- **Testability:** B
- **Context filter:** n/a. This card _is_ the filter. Output is ACCUMULATION | ADVANCING | DISTRIBUTION | DECLINING | UNCLEAR.
- **Setup:** daily defaults:
  - `s = (SMA200_t − SMA200_{t−20}) / ATR_t`: rising if `s ≥ +0.5`, falling if `s ≤ −0.5`, otherwise flat.
  - `x` = number of closes crossing SMA200 in the last 60 bars. This captures the book's price whipping around the 200-day MA.
  - `prior` = rate of change over the 150 bars that end 60 bars ago. That is the book's five-plus months of prior trend.
  - **ACCUMULATION:** SMA200 flat, `x ≥ 2`, `prior ≤ −15%`, swing trend ranging.
  - **DISTRIBUTION:** SMA200 flat, `x ≥ 2`, `prior ≥ +15%`, swing trend ranging.
  - **ADVANCING:** `C > SMA200`, SMA200 rising, swing trend up (HH+HL).
  - **DECLINING:** `C < SMA200`, SMA200 falling, swing trend down (LH+LL).
  - Anything else is **UNCLEAR**.
- **Entry trigger:** n/a. Permission matrix:
  - Accumulation: longs only (PA-02, PA-06, PA-11).
  - Advancing: longs (PA-01, PA-06, PA-09, PA-10, PA-11).
  - Distribution: shorts only (mirrored).
  - Declining: shorts.
  - Unclear: **no trades**. The book is explicit about this.
- **Stop loss:** n/a
- **Exit / target:** n/a. Also feeds F12 (choosing exits from higher-timeframe context).
- **Trade management:** n/a
- **Our interpretation:**
  - Every threshold, window length and slope normalisation.
  - The book's stage criteria are qualitative, apart from the five months and the 200-day MA.
  - Optional: require the stage sequence (advancing only after accumulation, with a close above the range high).
- **Parameters to sweep:** `smaPeriod: 200 [150–250]`, `slopeBars: 20 [10–40]`, `slopeFlatAtr: 0.5 [0.25–1.0]`, `crossWindow: 60 [40–120]`, `minCrosses: 2 [1–4]`, `priorBars: 150 [100–200]`, `priorRoc: 0.15 [0.10–0.30]`
- **Data needed:** daily OHLC with at least about 410 bars of warm-up. Newer crypto listings will be UNCLEAR for a long time. **Reuses:** `findSwingPoints`, `detectTrend`, `atrSeries`. **Missing:** SMA, the classifier itself.
- **Source's claims:** knowing the stage supposedly removes second-guessing. The book contradicts this itself: its USDCAD example could be read as either advancing or distribution (p. 90).

## Filters & money-management rules

Generic rules from the book, written to be codeable. Thresholds marked † are our interpretation.

- **F1 Risk per trade:** `riskAmt = 0.01 × equity`, at most 1% (pp. 71, 94).
  - Units: `qty = riskAmt / |entry − stop|`.
  - The forex version divides by pip value as well.
- **F2 Stop placement:**
  - The stop sits at the level that invalidates the setup, plus a 1·ATR buffer (pp. 69–70).
  - It is never placed just beyond a level's extreme (stop-run risk).
  - It is never set from P&L or account balance.
- **F3 Room to the first obstacle:** require `RewardToObstacle ≥ 0.8` (the author's personal minimum, p. 124).
  - The book rejects trades of about 0.3R (p. 92) and 0.46R (p. 124).
  - A higher win rate can justify less than 1:1, so treat the threshold as a sweep.
- **F4 No man's land:** no trade if price is more than 0.5·ATR† from every area of value and no Buildup is active (S&P 500, p. 125).
- **F5 No logical stop:** no trade if the invalidation level is more than 3·ATR† away (S&P 500, Gold, pp. 125, 127).
- **F6 Overstretched:** no with-trend entry when `(C − SMA50)/ATR > 2`† in a healthy trend. Wait for a pullback to the mean (pp. 105–106, T-Bond p. 126).
- **F7 Unclear structure:** stage UNCLEAR (PA-15) means no trade (pp. 37, 81).
- **F8 Entry type by trend class:**
  - Strong: breakouts or pre-breakout only (PA-08, PA-09).
  - Healthy: pullbacks to SMA50 (PA-10).
  - Weak: no breakouts; pullbacks to SMA200 or support with fixed targets only (pp. 103–104, 121).
- **F9 Break vs fade:**
  - Don't fade a zone with ZoneFatigue.
  - Don't short resistance in an uptrend while lows are rising into it (an ascending triangle). That pattern favours PA-06.
  - Mirror both for support and downtrends (pp. 42, 46–47).
- **F10 Volatility regime:**
  - Prefer entries when `ATR/close` is in the bottom 30%† of its 250-bar range.
  - Skip new entries when it is in the top 20%†.
  - The book says to enter quiet markets and expect expansion (pp. 114–115).
- **F11 Daily range exhaustion:**
  - If the current UTC day's range is at least `1.0 × ATR20(daily)`†, block continuation entries in the day's direction. Reversal triggers are still allowed.
  - The book only says ATR bounds a typical day's move (p. 109).
  - Needs intraday data and a day-boundary definition.
- **F12 Exit mode from higher-timeframe context** (pp. 113–114, 121, 123):
  - HTF strong trend in the trade's direction: trail.
  - HTF potential distribution (for a long): full exit at the nearest swing high.
  - HTF potential accumulation: HYBRID, 50% at resistance and the rest trailed.
  - Weak trend: fixed target.
  - Counter-trend trade: fixed target plus TR-PREVBAR.
- **F13 Exit mode from market behaviour:** PA-13 regime trending uses trailing exits; mean-reverting uses a fixed target at the prior day's high or low (p. 113).
- **F14 Partials:** the first partial exit is at most 50% of the position (pp. 77, 121).
- **F15 Target placement:** place targets 0.1·ATR† before the level (p. 121).
- **F16 Breakouts by stop order only:** enter breakouts with stop orders, never in anticipation (p. 90). PA-08 is the book's own exception.
- **F17 Discipline:**
  - Never remove or widen a stop.
  - No doubling down or martingale.
  - Don't change rules during a losing streak (pp. 14, 96).
- **F18 Evaluation:**
  - At least 100 trades per setup before judging it (p. 96).
  - `Expectancy = W%·avgWin − L%·avgLoss − (commission + slippage)` (p. 98).
  - Log every trade in R, with timeframe, setup tag, entry, exit and stop. Snapshot the higher-timeframe and entry-timeframe context (p. 97).
- **Trade frequency:** no cap is stated. The book only warns that low-frequency traders shouldn't expect daily profits (p. 20).

## Discretionary ideas (not codeable as-is)

- **Drawing S/R:** picking the obvious levels and nudging them for maximum touches depends on the viewer. Our zone clustering only approximates them, and five traders would draw five sets of lines (the book says so, p. 10).
- **Trendlines and channels as areas of value or stop anchors** (pp. 45–46, 74, 89, 108): there is no rule for picking the anchor points, so any version we code would be our own invention.
- **Ambiguous stages:** the author openly accepts both readings of a chart (USDCAD, p. 90) and hedges stage calls as potential. There is no deterministic rule behind his labels.
- **Pick-your-own entry triggers** (p. 83): MAEE and MBEE are templates, not strategies. Only the triggers the book actually names are carded.
- **Stop-hunt and trapped-trader stories** (pp. 68–69, 87): these explain behaviour but can't be tested on OHLCV. The only usable part is the 1 ATR stop buffer (F2) and the PA-04 pattern.
- **Managing a trade that stalls just short of its target** (WTI, p. 122): left as an open question. It can only become a parameter sweep.
- **Choosing exit style by what you can tolerate psychologically** (pp. 73–77): a personal preference, not a signal.
- **Scenario planning** (Gold, p. 127): the plan itself is discretionary. Its two scenarios are carded as PA-11 and PA-07.
- **Ignoring news** (pp. 24–25) and the self-fulfilling-prophecy argument for using popular tools (p. 45): worldview, nothing to compute. Our `services/news` risk badge is outside the book's scope.
- **Journal review** (mining your winners for patterns, pp. 98–99): this is data-mining done by hand. Our version is out-of-sample testing of any rule that comes out of it.

## Red flags

- **No real backtests.** The author concedes that accurate backtests are "near impossible" (p. 27). The only system test in the book (PA-13) is two equity-curve screenshots with no dates, costs or statistics.
- **Selection bias in the examples.** Apart from one stopped-out Copper trade (p. 82), every MAEE and MBEE trade illustration (pp. 82–92) is drawn with the target hit or the breakout running. The Trading Examples chapter hides outcomes on purpose (p. 117). Either way there is no usable outcome sample.
- **Hindsight levels and labels.** Zones, stages and buildups are drawn on finished charts. Stage calls are hedged as potential, and one chart is allowed both readings. As written, nothing can be falsified.
- **Unsupported performance numbers:**
  - Trend riding wins 30–45% of the time with average wins 2–3× average losses and gives back 30–50% of open profit (p. 75).
  - Low-volatility entries reach 1:5 or better (p. 115).
  - Turning points can be pinpointed accurately (p. 107).
  - The framework is called proven (p. 12).
  - None of these comes with data. The buildup and 20-MA observations come from the author reviewing his own trades, with no sample size.
- **Internal contradictions:**
  - The engulfing checklist (body covers body) disagrees with its explanation (close beyond the prior high or low) (pp. 53, 59).
  - The S/R guide says to adjust lines to maximise touches (p. 41), but also says many recent touches _weaken_ a level (p. 42).
  - The weak-trend chart is captioned as a healthy trend (p. 105).
  - The GBPUSD reversal is titled as a breakout (p. 123).
  - The pre-breakout text describes the bullish case while the chart shows the bearish one (p. 102).
  - The trend classes overlap and leave a gap: strong ≤ 38%, healthy ≤ 50%, weak ≥ 62%, and nothing defined in 50–62%.
- **Conflict with our codebase:** `scoreZone` (market-zones.ts) gives _more_ strength for more touches (up to 3). The book says frequent re-tests in a short window make a breakout more likely. Test both before PA-01/PA-02 rely on zone strength.
- **Low R:R bar.** A 0.8R minimum to the first obstacle only pays with a high win rate, and the book gives none.
- **Market mismatch.** The method was tuned on FX daily charts with pip-based examples. Crypto has almost no gaps (so the engulfing body rule is nearly automatic), much higher volatility (1·ATR stops are wide), and no session close. The Bitcoin examples are hand-picked accumulation breakouts.
- **Sales context.** The author says one reason for writing the book is to sell his premium training (p. 10). Key details (how to trail with ATR, the pre-breakout technique, drawing S/R) are pushed to an external bonus page, and his claimed track record is unverified.
- **Look-ahead risk in implementation.** Fractal swings need `k` future bars, and HTF candles must be closed. Charts drawn after the fact hide both problems; our harness must not.
