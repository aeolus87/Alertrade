# The Candlestick Trading Bible — strategy extraction

Source: _The Candlestick Trading Bible_ (self-published price-action ebook, 168 pages, mostly charts). Page numbers below are PDF pages; the book's printed page numbers are the same.

## Overview

- A beginner price-action ebook. Its whole method is **trend → level → signal**: find the trend (higher highs/higher lows, judged by eye), find a key level (horizontal S/R, a broken level being retested, 8/21 SMA, Fibonacci 50/61.8%, a trendline, a supply/demand zone), then wait for one of four trigger candles (pin bar, engulfing bar, inside bar, inside-bar false breakout).
- The first 50 pages are a glossary of patterns (doji family, morning/evening star, hammer/shooting star, harami, tweezers). The book never gives entry or exit rules for most of them and says not to trade any of them alone.
- Markets in the source: forex majors/crosses and gold on MT4 charts (roughly 2014–2016). The book says the method works in any market. Signal timeframes are 1H/4H/D. Weekly and daily are for context (top-down analysis). It warns against timeframes below 1H.
- Money management: risk 1–2% per trade, reward:risk of at least 2:1, a hard stop always, then set-and-forget. Volume, sessions and indicators beyond the 8/21 SMA and Bollinger Bands are never used.
- Adapting to crypto: markets trade 24/7, so there are no session gaps. The gap conditions are dropped and engulfing uses tolerances (see P-01). Use 00:00 UTC daily closes and Monday 00:00 UTC weekly closes.
- Nothing in the book is fully mechanical: trend, levels and large/small candles are always judged by eye. So no card below rates Testability A.
- This copy of the PDF has handwritten reader notes on a few pages (e.g. pp. 95, 108, 141, 156). They were ignored; they are not book content.

## Pattern definitions

### Notation

```
Bar i:  O, H, L, C
body    = abs(C − O)            range = H − L        (skip any bar with range == 0)
upper   = H − max(O, C)         lower = min(O, C) − L
bodyTop = max(O, C)             bodyBot = min(O, C)   bodyMid = (O + C) / 2
bull    = C > O                 bear  = C < O
ATR     = ATR(14) of the signal timeframe at the signal bar (indicators.ts atrSeries)
Multi-bar patterns: subscripts 1, 2, 3 = oldest → newest; the newest bar is the signal bar.
```

Detector rules **(our interpretation)**:

- Patterns are checked only on closed bars. A pattern is complete at the close of its last bar.
- All tolerances are in ATR units, so the same thresholds work on BTC and on small-cap coins.
- Noise floor: the signal bar of a one-bar pattern needs `range ≥ 0.5·ATR` (doji: `≥ 0.3·ATR`). The book's point is that small candles are noise.
- Report every match; strategies pick from them. Patterns overlap: a dragonfly doji is also a bullish pin bar; a tweezer bottom whose close is above the first bar's open is also a bullish engulfing; a harami is often also an inside bar.
- Patterns here are geometry only. Labels such as hammer (a pin bar at the bottom of a downtrend) come from context in the strategy cards and filters.

### Single-bar patterns

**P-03 Doji** (pp. 20–22). The book says open equals close; it means indecision.

- `body ≤ 0.1·range` **(our interpretation of open = close)**, `range ≥ 0.3·ATR`.

**P-04 Dragonfly doji** (pp. 23–24). Open, high and close about equal, with a long lower tail. The book calls it bullish.

- `body ≤ 0.1·range` and `upper ≤ 0.1·range`, so `lower ≥ 0.8·range` **(our interpretation)**. `range ≥ 0.5·ATR`.

**P-05 Gravestone doji** (pp. 25–27). The bearish mirror of P-04.

- `body ≤ 0.1·range` and `lower ≤ 0.1·range`. `range ≥ 0.5·ATR`.

**P-08 Bullish pin bar / hammer** (pp. 34–36, 81–87). The book treats hammer and bullish pin bar as the same thing: a very small body near the high, little or no upper wick, and a long lower tail. The only numeric rule in the book is in the shooting-star section: "the shadow should be twice the length of the real body" (p. 37). We apply it to both directions.

- `lower ≥ 2·body` (book)
- `lower ≥ 0.6·range` **(our interpretation: the tail must dominate the bar)**
- `upper ≤ 0.2·range` **(our interpretation of the near-absent upper wick in the hammer drawing)**
- `body ≤ 0.33·range` **(our interpretation of the very small body the book describes)**
- `range ≥ 0.5·ATR`
- Quality score for ranking only (book, pp. 81 and 84): `tailRatio = lower / range` (longer tail = stronger), plus a bonus if `bull`.
- Context label: call it a _hammer_ when it prints at a local low (the bar's low is the lowest of the last 10 bars) after a downtrend (F-1).

**P-09 Bearish pin bar / shooting star** (pp. 37–39, 81–87). The mirror of P-08.

- `upper ≥ 2·body`, `upper ≥ 0.6·range`, `lower ≤ 0.2·range`, `body ≤ 0.33·range`, `range ≥ 0.5·ATR`. Bonus if `bear`.
- Context label: call it a _shooting star_ at a local high after an uptrend.

### Two-bar patterns

**P-01 Bullish engulfing** (pp. 16–19, 109–111). The second body fully covers the first. The book also says one engulfing bar may swallow several earlier bars.

- `bear(1)` and `bull(2)`. Opposite colours follow the Nison criteria the book quotes on p. 111. On p. 19 the book says colour doesn't matter, so this is a switch: `engRequireOpposite = true`.
- Body engulf: `O2 ≤ C1 + ε` and `C2 > O1`, with `ε = 0.05·ATR` **(our interpretation)**. In 24/7 markets `O2` is almost always equal to `C1`, so a strict `O2 < C1` would almost never fire.
- `body2 ≥ 0.5·ATR` **(our interpretation: a meaningful second bar; the book only requires body2 > body1, which the conditions above already imply)**.
- Option `engMode = range`: also require `H2 ≥ H1` and `L2 ≤ L1`. On p. 16 the book says the whole previous candle is engulfed, not just its body.
- Strength: `engulfedCount` = number of consecutive earlier bars whose bodies fit inside `[O2, C2]`.

**P-02 Bearish engulfing**. The mirror of P-01: `bull(1)`, `bear(2)`, `O2 ≥ C1 − ε`, `C2 < O1`, `body2 ≥ 0.5·ATR`.

**P-10 Bullish harami** (pp. 40–42). A large mother bar, then a small baby bar whose body sits inside the mother's body.

- `bear(1)`, `body1 ≥ 0.6·ATR` **(our interpretation of large)**.
- `bodyTop2 ≤ O1` and `bodyBot2 ≥ C1` (baby body inside mother body).
- `body2 ≤ 0.5·body1` **(our interpretation)**. Baby colour can be anything (p. 41). The book contradicts itself: p. 40 says the second bar must close _outside_ the first, p. 41 says _inside_. We follow p. 41 and the illustrations.

**P-11 Bearish harami**. The mirror: `bull(1)`, `body1 ≥ 0.6·ATR`, `bodyTop2 ≤ C1`, `bodyBot2 ≥ O1`, `body2 ≤ 0.5·body1`.

**P-12 Inside bar** (pp. 137–142). The second bar's whole range sits inside the mother bar. The book also calls the harami an inside bar, but this chapter uses range containment.

- `H2 ≤ H1` and `L2 ≥ L1`, and not both equal.
- `range1 ≥ 0.8·ATR` **(our interpretation of a big mother bar)**.
- Has no direction of its own. The strategy decides (trend side or breakout side).

**P-13 Tweezer bottom** (pp. 43–46). A bearish bar, then a bullish bar that closes at or above the first bar's open.

- `bear(1)`, `bull(2)`, `body1 ≥ 0.5·ATR` **(our interpretation)**.
- `C2 ≥ O1 − 0.1·body1` (book: closes above or roughly at the first bar's open; the 0.1 is ours).
- Matching lows: `abs(L1 − L2) ≤ 0.1·ATR` **(our interpretation)**. This is the classic tweezer rule. The book's drawings show it but the text never says it. Without it a tweezer is just a near-engulfing. Switch: `tweezerMatchExtremes = true`.

**P-14 Tweezer top**. The mirror: `bull(1)`, `bear(2)`, `body1 ≥ 0.5·ATR`, `C2 ≤ O1 + 0.1·body1`, `abs(H1 − H2) ≤ 0.1·ATR`.

### Three-bar patterns

**P-06 Morning star** (pp. 28–30)

- Bar 1: `bear`, `body1 ≥ 0.6·ATR` **(our interpretation of the long first candle in the drawing)**.
- Bar 2 (the star): `body2 ≤ 0.3·body1` **(our interpretation of small; any colour, doji allowed)** and `max(O2, C2) < bodyMid1` **(our interpretation: the star stays in the lower half of bar 1's body or below it)**.
- Bar 3: `bull` and `C3 > bodyMid1` (book: closes above the middle of the first body).
- The book requires bar 3 to gap up. **Dropped** (`starRequireGap = false`): crypto has no gaps, and the book's own forex examples show none.

**P-07 Evening star** (pp. 31–33). The mirror: `bull(1)`, `body1 ≥ 0.6·ATR`, `body2 ≤ 0.3·body1`, `min(O2, C2) > bodyMid1`, `bear(3)`, `C3 < bodyMid1`, and `body3 ≥ 0.5·body1` **(our interpretation of a large bearish third candle)**.

**P-15 Bullish inside-bar false breakout (IBFB)** (pp. 148–157). An inside bar forms, the next bar breaks below the pattern and closes back inside the mother's range, all in one bar. Bars: 1 = mother, 2 = inside bar, 3 = break bar.

- P-12 holds on bars 1–2.
- `L3 < L1`: break below the mother. The p. 149 drawing has the wick beyond the mother. Option `ibfbBreakRef = inside`: use `L3 < L2` instead.
- `L1 < C3 ≤ H1`: close back inside the mother's range (book text).
- `H3 ≤ H1`: the break bar does not also break the other side **(our interpretation)**.
- Optional `bull(3)`. Not stated, though the drawing implies it. Default off.

**P-16 Bearish IBFB**. The mirror: P-12 on bars 1–2, `H3 > H1`, `L1 ≤ C3 < H1`, `L3 ≥ L1`.

Not defined: the abandoned baby appears only inside a quoted statistic (p. 139). The book gives no definition, so it is not in the detector.

## Strategy cards

### Shared execution rules

Every card points to these instead of repeating them. `R = abs(entry − stop)`. `stopBuffer = 0.1·ATR` **(our interpretation: the book puts stops just past the tail or pattern and gives no buffer)**. Market entries fill at the next bar's open. The book says to enter right after the close; on 24/7 markets the next open is effectively the same price.

| ID      | Used for                                             | Entry                                                                                                                                                                                                                       | Initial stop                                                                                           | Source                     |
| ------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------- |
| E-PIN-A | pin bar, aggressive                                  | market at next open                                                                                                                                                                                                         | long: `L_pin − stopBuffer`; short: `H_pin + stopBuffer`                                                | pp. 92–93                  |
| E-PIN-C | pin bar, conservative                                | limit at pin midpoint `(H+L)/2`, live for `limitBars` bars, cancelled if price reaches the target first                                                                                                                     | same as E-PIN-A                                                                                        | pp. 93–95                  |
| E-ENG   | engulfing (also borrowed for other 2–3 bar patterns) | market at next open                                                                                                                                                                                                         | long: `min(L1, L2) − stopBuffer`; short: `max(H1, H2) + stopBuffer` (beyond the pattern, per the book) | pp. 134–135                |
| E-IB    | inside bar                                           | stop order 1 tick past the mother high (long) or low (short), placed when the inside bar closes, live for `ibBars` bars, cancelled if the other side of the mother trades first                                             | the other end of the mother bar ± stopBuffer                                                           | pp. 141, 144               |
| E-IBFB  | inside-bar false breakout                            | market at next open after the break bar closes                                                                                                                                                                              | past the break bar's extreme ± stopBuffer                                                              | pp. 153, 157               |
| T-NEXT  | all                                                  | target = near edge of the closest opposing S/R zone (signal timeframe or higher) or range boundary beyond the entry. If there is none, use `fallbackR·R` **(our interpretation; the book always assumes there is a level)** | —                                                                                                      | pp. 93, 104, 134, 141, 157 |
| RR-GATE | all                                                  | skip the trade if `(target − entry)/R < minRR` (default 2)                                                                                                                                                                  | —                                                                                                      | p. 133                     |

---

### CB-01 — Pin bar with the trend at a horizontal / role-reversal level

- **Source:** _Trading the pin bar with the trend_, _Trading tactics_, _Trading pin bars with confluence_, _Pin bar trade examples_, pp. 83–102, 158
- **Style:** trend-continuation
- **Timeframes / markets in source:** 4H and daily; forex pairs and gold
- **Testability:** B
- **Context filter:** Trend (F-1) in the trade direction on the signal timeframe; top-down alignment (F-2); price is pulling back (F-12); a horizontal S/R zone is touched (F-4), preferably a role-reversal zone (F-5: broken resistance now support, or the reverse); confluence ≥ 2 (F-10).
- **Setup:** P-08 for longs, P-09 for shorts. The tail touches the zone (F-4) and the close is on the trend side of the zone.
- **Entry trigger:** `entryMode = aggressive` → E-PIN-A; `conservative` → E-PIN-C (50% retrace limit).
- **Stop loss:** past the tail tip ± stopBuffer.
- **Exit / target:** T-NEXT (next resistance for longs, next support for shorts); RR-GATE at 2R.
- **Trade management:** none stated. The book says set-and-forget (M-4).
- **Our interpretation:**
  - Pin geometry thresholds as in P-08/P-09.
  - Trend from confirmed swing structure (F-1). The book judges it by eye.
  - A pullback to the level means the pin's tail is the lowest low of the last 3 bars and price is below the last confirmed swing high (F-12).
  - The conservative limit expires after 3 bars. The book gives no expiry.
  - Fallback target 3R when no opposing zone exists.
- **Parameters to sweep:** `pinTailBodyMult: 2 [1.5–4]`, `pinTailRangeMin: 0.6 [0.5–0.75]`, `entryMode: aggressive [aggressive | conservative]`, `limitBars: 3 [1–6]`, `swingLookback: 5 [3–10]`, `touchTolAtr: 0.1 [0–0.3]`, `stopBufferAtr: 0.1 [0–0.5]`, `minRR: 2 [1.5–3]`, `fallbackR: 3 [2–5]`
- **Data needed:** OHLCV on the signal timeframe plus 1D/1W for top-down; no volume, no sessions. Reuses: `findSwingPoints`/`detectTrend` (market.ts), S/R zones (market-zones.ts), ATR (indicators.ts). Missing: candlestick pattern detector, role-reversal (flipped-level) tracking, 1W zones/trend.
- **Source's claims:** the conservative entry gives more than 5:1 reward:risk, and one such trade a month is enough to live on (p. 94). Both rest on one hand-picked chart. No win rate, no sample.

### CB-02 — Pullback to the 8/21 SMA in a trend (pin bar or engulfing)

- **Source:** pin bar with the 21 MA as dynamic S/R, pp. 89–91, 161; _Trading the engulfing bar with moving averages_, pp. 117–119; 8/21 MA as confluence, p. 96
- **Style:** trend-continuation
- **Timeframes / markets in source:** 4H and daily (the engulfing version names daily and 4H explicitly); forex
- **Testability:** B
- **Context filter:** SMA21 is sloping in the trade direction (`SMA21[i] − SMA21[i−5] > 0` for longs); the close is on the trend side of SMA21; trend (F-1) agrees; no MA trades in a range (F-9); top-down alignment (F-2).
- **Setup:** P-08/P-09 or P-01/P-02 whose extreme touches an MA. For longs: `patternLow ≤ SMA_k + 0.1·ATR`, where `k ∈ {8, 21}` and patternLow is `L` (pin) or `min(L1, L2)` (engulfing). The close must be on the trend side of SMA21.
- **Entry trigger:** pin → E-PIN-A or E-PIN-C; engulfing → E-ENG.
- **Stop loss:** per the entry rule (past the pattern extreme ± stopBuffer).
- **Exit / target:** T-NEXT; RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Simple MAs. The book specifies simple MAs for the 8/21 pair (p. 117) and doesn't specify for the pin-bar 21 MA.
  - MA direction = slope over 5 bars.
  - The book offers the 21 MA for pins only when no static level can be drawn. That can't be tested, so it is a switch (`requireNoStaticLevel`, default false).
- **Parameters to sweep:** `maFast: 8 [5–13]`, `maSlow: 21 [20–50]`, `maTouch: either [fast | slow | either]`, `slopeBars: 5 [3–10]`, `signal: both [pin | engulfing | both]`, `touchTolAtr: 0.1 [0–0.3]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV only. Reuses: swings/trend (market.ts), zones for targets (market-zones.ts), ATR. Missing: SMA, candlestick pattern detector.
- **Source's claims:** calls the MA + engulfing combination the perfect way to make money (p. 117). No evidence.

### CB-03 — Engulfing with the trend at S/R (trend–level–signal)

- **Source:** _How to trade the engulfing bar price action signals_, pp. 112–116; _Money management trading rules_ / entry-and-exit strategy, pp. 133–135; trade examples, p. 158
- **Style:** trend-continuation
- **Timeframes / markets in source:** 4H and daily; forex
- **Testability:** B
- **Context filter:** Trend (F-1) plus top-down alignment (F-2); pullback (F-12) into a horizontal or role-reversal zone (F-4, F-5); confluence ≥ 2 (F-10). On p. 18 the book also says a bullish engulfing inside an uptrend signals continuation, which is the same context.
- **Setup:** P-01 for longs, P-02 for shorts. The pattern's extreme touches the zone and the engulfing close is on the trend side.
- **Entry trigger:** E-ENG (market at next open).
- **Stop loss:** past the two-bar pattern extreme ± stopBuffer.
- **Exit / target:** T-NEXT; RR-GATE at 2R (the book explicitly says to skip setups under 2:1).
- **Trade management:** none. Set-and-forget is stated (p. 135).
- **Our interpretation:**
  - Below the pattern means below the lower low of the two bars.
  - The book says the same rules work for inside bars (p. 115), so `signal` may include P-12 executed with E-IB.
- **Parameters to sweep:** `engMode: body [body | range]`, `engRequireOpposite: true [true | false]`, `engMinBodyAtr: 0.5 [0.3–1.0]`, `swingLookback: 5 [3–10]`, `touchTolAtr: 0.1 [0–0.3]`, `stopBufferAtr: 0.1 [0–0.5]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV plus 1D/1W. Reuses: swings/trend, market-zones, ATR. Missing: pattern detector, role-reversal tracking, 1W.
- **Source's claims:** one example at 3:1, plus arithmetic showing 3 wins and 7 losses at 3R still profits (p. 134). The arithmetic is right, but nothing shows the setup actually reaches 3R or wins 30% of the time.

### CB-04 — Fibonacci 50–61.8% pullback in a trend (engulfing / pin / IBFB)

- **Source:** _How to trade the engulfing bar with Fibonacci retracement_, pp. 120–121; _Trading inside bar false breakouts with Fibonacci retracements_, pp. 154–156; pin examples, pp. 100–102, 158
- **Style:** trend-continuation
- **Timeframes / markets in source:** daily and 4H; forex
- **Testability:** B
- **Context filter:** Trend (F-1). Impulse leg = the last confirmed swing low to the swing high that follows it (mirror for shorts). Leg size `≥ minLegAtr·ATR`, which stands in for the book's requirement of a strong move. Retracement band = `[swingHigh − 0.618·leg, swingHigh − 0.5·leg]`. The setup is invalid if price trades past the leg's origin (100%).
- **Setup:** the signal's extreme falls inside the band ± `touchTolAtr·ATR` and the close is on the trend side of the band's far edge. Signal: P-01/P-02 (book's main case), P-08/P-09, or P-15/P-16.
- **Entry trigger:** per signal: E-ENG, E-PIN-A/C, E-IBFB.
- **Stop loss:** per signal.
- **Exit / target:** T-NEXT (in the book's examples this is usually the prior swing extreme or the next S/R); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - The book's 61% means 61.8%.
  - Use the most recent confirmed swing pair as the leg.
  - The minimum leg size is our addition.
  - A role-reversal S/R confluence is optional (F-10).
- **Parameters to sweep:** `fibLow: 0.5 [0.382–0.5]`, `fibHigh: 0.618 [0.618–0.786]`, `minLegAtr: 3 [2–6]`, `signal: any [engulfing | pin | ibfb | any]`, `swingLookback: 5 [3–10]`, `touchTolAtr: 0.1 [0–0.3]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV only. Reuses: swings, ATR, zones (targets). Missing: Fibonacci-retracement helper, pattern detector.
- **Source's claims:** most big moves retrace to 50–61% (p. 120), credited to unnamed chart technicians, and says this predicts the next move with high accuracy. No data.

### CB-05 — Trendline touch in a trend (engulfing; also pin / IBFB)

- **Source:** _How to draw trendlines_, pp. 61–62; _Trading the engulfing bar with trendlines_, pp. 122–124; list of key IBFB levels, p. 151
- **Style:** trend-continuation
- **Timeframes / markets in source:** 4H and daily only (the book says not to draw trendlines on smaller timeframes)
- **Testability:** B
- **Context filter:**
  - Uptrend line: through the last two confirmed swing lows on 4H or 1D, with the second higher than the first, at least `minAnchorGapBars` apart. Downtrend line: through the last two swing highs, falling.
  - No close more than `violationTolAtr·ATR` past the line between the first anchor and the signal. This is our reading of the book's advice not to force a trendline.
- **Setup:** P-01/P-02 (or a pin / IBFB) whose extreme touches the line's value at the signal bar (F-4 with a line level) and closes on the trend side.
- **Entry trigger:** per signal.
- **Stop loss:** per signal.
- **Exit / target:** T-NEXT; RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Which anchors to use, the minimum gap between them, and the violation tolerance are ours.
  - The book requires only 2 swings and says the levels must be clear, which can't be coded as written.
- **Parameters to sweep:** `anchorSwingLookback: 5 [3–10]`, `minAnchorGapBars: 10 [5–30]`, `violationTolAtr: 0.25 [0–0.5]`, `touchTolAtr: 0.1 [0–0.3]`, `signal: engulfing [engulfing | pin | ibfb | any]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV (4H/1D). Reuses: swings, ATR, zones. Missing: trendline fitter, pattern detector.
- **Source's claims:** trendlines work in all markets. No evidence.

### CB-06 — Engulfing at a fresh supply/demand zone

- **Source:** _The engulfing pattern with supply and demand zones_, pp. 130–132; entry/exit example, pp. 133–135
- **Style:** reversal
- **Timeframes / markets in source:** 4H and daily zones (named as the strongest); forex; examples come from both trending and ranging markets
- **Testability:** B
- **Context filter:** Zone quality uses the book's three criteria, made numeric **(our interpretation)**:
  1. Strength of departure: a base of at most `baseMaxBars` bars, each with body ≤ 0.5·ATR, followed within `departureBars` bars by a move of at least `departureAtr·ATR` away from the base. This is our reading of price leaving the zone quickly.
  2. Reward:risk to the next opposing level ≥ 2 (RR-GATE).
  3. The zone is built on 4H or 1D. Zone bounds = the base bars' high and low. Only the first return to a zone counts.
- **Setup:** price comes back into the zone. P-02 at supply or P-01 at demand: the pattern's extreme is inside or through the zone and the close is on the departure side of the zone midpoint.
- **Entry trigger:** E-ENG.
- **Stop loss:** past whichever is further, the pattern extreme or the zone's far edge, ± stopBuffer. The p. 135 chart puts the stop just above the zone/pattern.
- **Exit / target:** T-NEXT (p. 135 targets the next support); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - How zones are built, and the fresh-only rule, are ours.
  - Unmitigated order blocks are an acceptable stand-in for zones.
  - The text on p. 134 describes a buy at demand while its chart shows a sell at supply; both directions are allowed.
- **Parameters to sweep:** `baseMaxBars: 3 [1–5]`, `departureAtr: 2 [1.5–4]`, `departureBars: 3 [1–5]`, `freshOnly: true [true | false]`, `zoneTf: 4h [4h | 1d]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV (4H/1D). Reuses: order-blocks.ts (unmitigated OBs as zone proxy), fvg.ts (displacement evidence), market-zones (targets), ATR. Missing: explicit base/departure zone detector, pattern detector.
- **Source's claims:** supply/demand zones are more powerful than S/R because banks place orders there. Narrative only.

### CB-07 — Inside-bar breakout with a strong trend (continuation)

- **Source:** _How to trade the inside bar candlestick patterns_, pp. 140–142; _Tips on trading the inside bar_, pp. 146–147
- **Style:** trend-continuation
- **Timeframes / markets in source:** daily and 4H; forex (the book says 5m is possible for experienced traders)
- **Testability:** B
- **Context filter:**
  - Strong trend: F-1 trend, plus a net move over the last `strongTrendBars` bars of at least `strongTrendAtr·ATR` in the trend direction. This is our stand-in for a strongly moving market.
  - Top-down alignment (F-2).
  - Tip 3 says trade only from key levels: if `requireLevel`, the mother or inside bar must touch a zone, SMA21, or Fib band (F-4).
- **Setup:** P-12. Trade only on the trend side.
- **Entry trigger:** E-IB: buy-stop above the mother high in an uptrend, sell-stop below the mother low in a downtrend.
- **Stop loss:** the other end of the mother bar ± stopBuffer (book: above the mother bar for shorts).
- **Exit / target:** T-NEXT (book: next support); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - The strong-trend proxy is ours.
  - The order lives for 3 bars.
  - Breakout of the pattern means past the mother's extremes.
  - When inside bars come in a row, each is a separate setup.
- **Parameters to sweep:** `ibMotherMinAtr: 0.8 [0.5–1.5]`, `ibBreakRef: mother [mother | inside]`, `ibBars: 3 [1–5]`, `strongTrendAtr: 3 [2–6]`, `strongTrendBars: 20 [10–40]`, `requireLevel: true [true | false]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: swings/trend, ATR, zones. Missing: pattern detector, stop-order fills in the backtester, SMA/Fib (if `requireLevel` uses them).
- **Source's claims:** quotes Bulkowski second-hand: 65% reversal and 52% continuation for inside bars (p. 138). No pattern definition or sample is given, so it is not evidence for this setup.

### CB-08 — Inside bar after a horizontal-level break (breakout confirmation)

- **Source:** _How to trade the inside bar breakout with support and resistance_, pp. 143–145
- **Style:** breakout
- **Timeframes / markets in source:** 4H; forex
- **Testability:** B
- **Context filter:** A horizontal zone with at least `levelMinTouches` earlier touches (the p. 145 example held twice) breaks: a bar closes past the zone by at least `breakCloseAtr·ATR`.
- **Setup:** P-12 where the mother is the breakout bar or one of the next `ibWindow` bars.
- **Entry trigger:** E-IB in the breakout direction. The book says to enter on the inside-bar break, not on the level break.
- **Stop loss:** the other end of the mother bar ± stopBuffer (the p. 144 chart puts it above the mother for a short).
- **Exit / target:** T-NEXT in the breakout direction (p. 144: next support); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Break size, touch count and window are ours.
  - If the mother breaks the other way first and closes back inside, the E-IB order is cancelled; that situation is CB-13's trap setup.
- **Parameters to sweep:** `levelMinTouches: 2 [2–4]`, `breakCloseAtr: 0.25 [0–0.5]`, `ibWindow: 2 [1–5]`, `ibBars: 3 [1–5]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: market-zones (`touchCount`), structure-events (BOS as the break event), ATR. Missing: pattern detector, stop-order fills.
- **Source's claims:** calls the inside bar one of the most reliable signals. No data.

### CB-09 — Inside-bar false breakout with the trend at a key level

- **Source:** _How to trade the false breakout of the inside bar_, pp. 148–150; examples, pp. 151–153; with Fibonacci, pp. 154–156
- **Style:** trend-continuation (the book calls it a reversal at levels and a continuation with the trend; its examples are all pullback-ends inside trends)
- **Timeframes / markets in source:** 4H and daily; forex
- **Testability:** B
- **Context filter:** Trend (F-1) plus top-down alignment (F-2); pullback into a key level (book list, p. 151: S/R or S/D zone, Fib 50/61.8, 21 MA, trendline). The break bar's false-break wick is what touches the level (F-4).
- **Setup:** P-16 in a downtrend at resistance (spike above the mother high, close back inside the mother's range); P-15 in an uptrend at support.
- **Entry trigger:** E-IBFB (market at next open after the break bar closes).
- **Stop loss:** past the break bar's extreme ± stopBuffer (the p. 153 chart puts it above the spike).
- **Exit / target:** T-NEXT; RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - The break is measured against the mother bar.
  - The reversal must happen within the same bar.
  - A break bar that clears both sides is rejected.
  - Level types are switches.
- **Parameters to sweep:** `ibfbBreakRef: mother [mother | inside]`, `ibfbCloseZone: motherRange [motherRange | insideRange]`, `levelType: any [sr | fib | sma21 | trendline | any]`, `stopBufferAtr: 0.1 [0–0.5]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: swings, zones, ATR, liquidity.ts (equal highs/lows as stop-pool levels, optional). Missing: pattern detector, SMA, Fib, trendlines.
- **Source's claims:** an example of risking 50 points to make 400 (8:1, p. 157), and calls the setup very profitable. One example, hindsight target.

### CB-10 — Range-boundary reversal (pin bar / engulfing / inside bar)

- **Source:** _The ranging market_, method 1, pp. 64–65; _Trading pin bars in range-bound markets_, pp. 103–105; engulfing in sideways markets, strategy 1, pp. 125–128; trade examples, p. 160
- **Style:** range
- **Timeframes / markets in source:** daily and 4H; forex and gold
- **Testability:** B
- **Context filter:** Range regime (F-6: at least 2 touches of support and 2 of resistance, the book's own rule on p. 103); not choppy (F-7); signals only at the boundaries (F-8). Long at support, short at resistance. No trend requirement and no MA tools (F-9).
- **Setup:** P-08/P-09, P-01/P-02, or P-12 (p. 160 shows an inside bar at support). The pattern's extreme touches the boundary zone and the close is back inside the range.
- **Entry trigger:** pin → E-PIN-A or E-PIN-C (p. 104 offers both); engulfing → E-ENG; inside bar → E-IB toward the range interior.
- **Stop loss:** past whichever is further, the boundary zone's far edge or the pattern extreme, ± stopBuffer. On p. 104 the book puts the stop past the level; its text wrongly puts it above support for a buy.
- **Exit / target:** near edge of the opposite boundary (p. 104); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Range window, touch band and minimum height are ours.
  - For an inside bar at a boundary, the entry rule is ours; the book shows the trade but not its execution.
- **Parameters to sweep:** `rangeLookback: 100 [50–200]`, `rangeMinTouches: 2 [2–4]`, `rangeMinHeightAtr: 4 [3–8]`, `boundaryBandAtr: 0.5 [0.25–1]`, `signal: any [pin | engulfing | insideBar | any]`, `entryMode: aggressive [aggressive | conservative]`, `stopBufferAtr: 0.1 [0–0.5]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: `findSwingPoints`, market-zones (clustering, `touchCount`), liquidity.ts (equal highs/lows ≈ repeated touches), ATR. Missing: explicit range detector, pattern detector.
- **Source's claims:** calls this the easiest way to make money in ranges, and says markets range more than 70% of the time (p. 125). No source given.

### CB-11 — Range boundary + Bollinger Band false break with a pin bar

- **Source:** _How to confirm pin bar signals using technical indicators_, pp. 106–108
- **Style:** range
- **Timeframes / markets in source:** daily; forex
- **Testability:** B
- **Context filter:** Range regime (F-6); signal at a boundary (F-8). The book uses the bands only as confirmation inside ranges, never as a signal on their own.
- **Setup:** P-09 at resistance with `H > BBupper` and `C < BBupper`, and the tail touching the resistance zone (F-4). Mirror for longs: P-08, `L < BBlower`, `C > BBlower`, at support.
- **Entry trigger:** E-PIN-A (the book says to just execute).
- **Stop loss:** past the pin tail ± stopBuffer (the book says to place a stop but not where; this follows its pin-bar rule).
- **Exit / target:** opposite range boundary (not stated here; same as CB-10); RR-GATE.
- **Trade management:** set-and-forget (stated, p. 107).
- **Our interpretation:**
  - The book gives no Bollinger settings, so we use 20-period SMA basis, 2σ, on closes.
  - A false breakout of the band means the wick goes outside the band and the close is back inside.
- **Parameters to sweep:** `bbPeriod: 20 [14–30]`, `bbStd: 2 [1.5–2.5]`, `requireZoneTouch: true [true | false]`, `pinTailRangeMin: 0.6 [0.5–0.75]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: market-zones, swings, ATR. Missing: Bollinger Bands, range detector, pattern detector.
- **Source's claims:** calls the band pierce a clear confirmation. Two daily examples, no statistics.

### CB-12 — Range breakout and breakout-retest

- **Source:** _The ranging market_, methods 2 and 3, pp. 65–67; pin bar range breakout-retest, pp. 105–106; engulfing in sideways markets, strategy 2, p. 128
- **Style:** breakout
- **Timeframes / markets in source:** 4H and daily; forex
- **Testability:** B (the plain-breakout variant has no stop or target in the source)
- **Context filter:** A valid range (F-6) with height ≥ `rangeMinHeightAtr·ATR`. Breakout = a close past the boundary zone by at least `breakCloseAtr·ATR`.
- **Setup:**
  - `mode = retest` (the book's preferred version for pins and engulfing): within `retestBars` bars after the breakout, price comes back to the broken boundary (F-4 touch from the new side) and prints P-08/P-09 or P-01/P-02 in the breakout direction.
  - `mode = breakout`: no candle signal; the breakout close itself is the setup.
- **Entry trigger:** retest → E-PIN-A or E-ENG; breakout → market at the next open.
- **Stop loss:** retest → past the signal extreme ± stopBuffer; breakout → `boundary ∓ breakoutStopAtr·ATR` back inside the range **(our interpretation; the book is silent)**.
- **Exit / target:** T-NEXT past the range; RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Break-confirmation threshold and retest window are ours.
  - A retest is void if price closes back inside the range by more than 0.5·ATR; that becomes a CB-13 trap.
  - The book itself warns that boundaries are often overshot, which argues against `mode = breakout`.
- **Parameters to sweep:** `mode: retest [retest | breakout]`, `breakCloseAtr: 0.25 [0–1]`, `retestBars: 10 [3–20]`, `breakoutStopAtr: 0.5 [0.25–1.5]`, `rangeMinHeightAtr: 4 [3–8]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: market-zones, structure-events (BOS ≈ breakout), swings, ATR. Missing: range detector, pattern detector.
- **Source's claims:** a pullback after a breakout is a great opportunity with good reward:risk. No data.

### CB-13 — Range false breakout (trap) reversal with engulfing or IBFB

- **Source:** warning that range boundaries often get overshot, p. 66; engulfing in sideways markets, strategy 3 (false breakout), pp. 128–129; IBFB in ranges, pp. 156–157
- **Style:** range
- **Timeframes / markets in source:** 4H and daily; forex
- **Testability:** B
- **Context filter:** Range regime (F-6). Price trades past a boundary zone (e.g. `H > resistance.top`) but the signal closes back inside the range. The overshoot is capped: if the close lands more than `maxOvershootAtr·ATR` past the boundary, it is a real breakout, not a trap.
- **Setup:**
  - (a) Engulfing variant: P-02 whose pattern high is above `resistance.top` and whose close is below `resistance.bottom`.
  - (b) IBFB variant: an inside bar at the boundary, then P-16 whose spike clears both the mother high and `resistance.top`, closing back below `resistance.top`.
  - Mirror both for support.
- **Entry trigger:** E-ENG or E-IBFB (p. 157: enter after the break bar closes).
- **Stop loss:** above the false-break high ± stopBuffer (p. 157).
- **Exit / target:** opposite range boundary (the next support, p. 157); RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - The overshoot cap is ours.
  - The close must be back inside the zone, not just inside the mother bar.
- **Parameters to sweep:** `maxOvershootAtr: 1.0 [0.25–2]`, `signal: any [engulfing | ibfb | any]`, `stopBufferAtr: 0.1 [0–0.5]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV. Reuses: market-zones, liquidity.ts (equal highs/lows as the trap level), ATR. Missing: range detector, pattern detector.
- **Source's claims:** the method buys bottoms and sells tops (p. 129) and is very profitable. No data.

### CB-14 — Counter-trend reversal at a weekly level (top-down)

- **Source:** _Time frames and top down analysis_, pp. 70–78
- **Style:** reversal
- **Timeframes / markets in source:** weekly context, daily trigger (4H trigger with W+D context also described); forex
- **Testability:** B
- **Context filter:**
  - A weekly S/R zone built from 1W swings with at least `wZoneMinTouches` rejections. Price is now inside it.
  - Optional weekly rejection: the last weekly bar at the zone has its wick toward the zone ≥ `wRejectionWickPct` of its range, or is a weekly IBFB.
  - The daily trend may run against the trade. This is the only card that allows counter-trend; the book says it is for experienced traders.
- **Setup:** a daily P-09, P-16 or P-02 whose extreme is inside the weekly resistance zone (mirror at support).
- **Entry trigger:** per signal (E-PIN-A, E-IBFB, E-ENG).
- **Stop loss:** per signal; option: past the weekly zone's far edge.
- **Exit / target:** not stated. Borrowed from CB-03: T-NEXT on daily zones, RR-GATE.
- **Trade management:** none stated.
- **Our interpretation:**
  - Weekly zone construction, the rejected-twice threshold and the rejection-wick test are ours.
  - The exit is borrowed.
  - The book's other lesson from this chapter is a veto, not a setup: don't take a daily signal that runs into a weekly opposing zone (F-11).
- **Parameters to sweep:** `wZoneMinTouches: 2 [1–3]`, `wRejectionWickPct: 0.5 [0.3–0.7]`, `requireWeeklyRejection: true [true | false]`, `signal: any [pin | ibfb | engulfing | any]`, `minRR: 2 [1.5–3]`
- **Data needed:** OHLCV on 1W and 1D. Reuses: market-zones clustering (needs 1W input), swings, ATR. Missing: 1W timeframe support, pattern detector.
- **Source's claims:** says counter-trend works once mastered. Two picked examples. The single-timeframe failure example is staged to make the point.

### CB-15 — Classic reversal patterns at trend extremes (doji family, stars, harami, tweezers)

- **Source:** _Candlestick patterns_ chapter, pp. 14–46
- **Style:** reversal
- **Timeframes / markets in source:** not specified (the charts look like 4H/daily forex)
- **Testability:** C
- **Context filter:** At the bottom of a downtrend or top of an uptrend, ideally near S/R. The book says the gravestone must be near resistance (p. 26); tweezers and the morning star near support.
- **Setup:** P-03 to P-07, P-10/P-11, P-13/P-14 (bullish versions at lows, bearish at highs).
- **Entry trigger:** none stated. The book says never to trade these alone and doesn't come back to them later.
- **Stop loss:** none stated.
- **Exit / target:** none stated.
- **Trade management:** none, apart from the doji take-profit idea (M-6).
- **Our interpretation:**
  - Testing this means writing our own strategy. One candidate: extreme = the pattern low is the lowest low of the last 20 bars after an F-1 downtrend, with a support-zone touch (F-4), executed with E-ENG + T-NEXT + RR-GATE.
  - Treat that as a baseline or control, not as the book's strategy.
- **Parameters to sweep:** `pattern: all [doji | dragonfly | gravestone | morningStar | eveningStar | harami | tweezer]`, `extremeLookback: 20 [10–50]`, `requireZoneTouch: true [true | false]`, plus the pattern thresholds from the definitions
- **Data needed:** OHLCV. Reuses: swings, zones, ATR. Missing: pattern detector.
- **Source's claims:** calls the stars powerful reversal signals and says reading the hammer lets you predict direction with high accuracy (pp. 35–36). No evidence.

## Filters & money-management rules

Filters (referenced by the cards):

- **F-1 Trend.** Swings come from `findSwingPoints(candles, swingLookback = 5)` on the signal timeframe. A swing at index `j` may be used only from bar `j + swingLookback` onward; it isn't confirmed before then, so using it earlier is lookahead in backtests. Uptrend = the last two confirmed swing highs **and** lows are rising (`detectTrend`); downtrend is the mirror; anything else is ranging. The book wants trend judged on 4H/D/W, never on small timeframes (p. 53).
- **F-2 Top-down alignment.** Signal on 4H → the 1D trend must equal the trade direction and the 1W trend must not oppose it. Signal on 1H → the 1D trend must equal the direction. Signal on 1D → the 1W trend must equal the direction (pp. 70–71). **(Our interpretation of align.)** CB-14 is exempt.
- **F-3 Timeframes.** Signal timeframes are 1H, 4H and 1D only (pp. 70, 83, 146). Start crypto tests on 4H and 1D.
- **F-4 Level touch.** Long: the pattern's low `≤ level.top + touchTolAtr·ATR` and the close `≥ level.bottom`. Short: the mirror. For line levels (MA, trendline, Fib edge) top and bottom are the same price. **(Our interpretation of a rejection from the level.)**
- **F-5 Role reversal.** A zone that held as resistance (≥ 2 touches) becomes support once a bar closes above `zone.top + 0.25·ATR`. The mirror applies for support turning into resistance (pp. 58–59, 98). **(The thresholds are ours.)**
- **F-6 Range regime.**
  - Over `rangeLookback` bars: at least 2 confirmed swing highs inside a resistance band and at least 2 swing lows inside a support band (p. 103). Bands are `boundaryBandAtr·ATR` wide.
  - No close outside the bands since the first touch.
  - Height (support.bottom to resistance.top) of at least `rangeMinHeightAtr·ATR`.
- **F-7 No-trade / choppy.** No trades when there is neither a trend (F-1) nor a valid range (F-6) (pp. 68, 79, 126). Optional extra proxy **(ours)**: efficiency ratio `abs(C[i] − C[i−20]) / Σ abs(ΔC)` below 0.2 → no trade.
- **F-8 Boundaries only.** In a range, take signals only at the boundary zones, never mid-range (p. 160).
- **F-9 No MAs in ranges.** MA-based levels are switched off when F-6 holds (p. 117).
- **F-10 Confluence count.** Factors: trend aligned, horizontal/SR/SD zone touch, SMA8/21 touch, Fib 50–61.8 touch, trendline touch. Require at least `minConfluence` (default 2). The book says one or two factors plus a good signal are enough (pp. 96–97).
- **F-11 Higher-timeframe opposing-level veto.** Skip the trade if a 1D or 1W opposing zone sits between the entry and the 2R point. This is the lesson of pp. 72–74: a daily bullish pin failed right under weekly resistance.
- **F-12 Pullback** (with-trend cards). Long: the pattern's low is the lowest low of the last `pullbackBars` (default 3) bars, and the close is below the last confirmed swing high. The mirror for shorts. **(Our proxy for the book's end-of-retracement / start-of-impulse idea, pp. 54–57.)**

Money management:

- **M-1 Position size.** `size = equity × riskPct / R`. `riskPct` default 1%, never above 2% (p. 135).
- **M-2 Minimum reward:risk 2:1** to T-NEXT, otherwise skip (p. 133). Page 163 only forbids trades below 1:1; we use the stricter 2.
- **M-3 Hard stop** placed with the entry; never mental, never widened (p. 165).
- **M-4 Set-and-forget.** No changes after entry (pp. 135, 165). Break-even, trailing stops and partials are never mentioned.
- **M-5 Single target** at the next opposing level (T-NEXT).
- **M-6 Optional doji take-profit.** In an open trade, if a P-03 doji prints while price is at least 2R in profit or at a new 20-bar extreme in the trade direction, exit at the next open. The book only says a doji at a trend extreme is a cue to take profits (pp. 21–22); the thresholds are **(our interpretation)**.

Backtest conventions **(ours, not from the book)**:

- Signals are evaluated at bar close.
- Market fills at the next open, with fees and slippage applied.
- If the stop and target are both hit in the same bar, assume the stop was hit first.
- One position per symbol.
- Limit and stop orders follow the expiry rules in E-PIN-C and E-IB.

## Discretionary ideas (not codeable as-is)

- **Psychology of each candle** (who is in control). Narrative only; no rule follows from it.
- **Entering at the start of the impulsive move** (pp. 54–57). You only know a move was the impulse afterwards. F-12 is our rough proxy.
- **Telling choppy apart from ranging by zooming out on the daily chart** (p. 68). Subjective; F-7 is our proxy.
- **Reading the previous weekly candle** for clues about the next move (p. 71). The book never says what to read.
- **Trendlines must be clear and never forced** (p. 61). There's no criterion; CB-05 uses our version.
- **Vertical trendlines for price and time** (p. 122); **channels, flags, triangles** as levels (p. 114); **pivot points** (p. 142). Mentioned but never defined.
- **Making sure the breakout is real** (p. 67). No test is given; CB-12's close threshold is ours.
- **Choosing aggressive vs conservative pin entries through experience** (p. 95). Made into a sweep parameter instead.
- **Banks hunting stops; institutions' pending orders at supply/demand** (pp. 130–131, 148). A story the data can't confirm; only the price pattern is testable.
- **200-SMA trend filter, MA crossovers, overbought distance from the MA** (p. 117). The book describes these as what other traders do and rejects them for itself, so they aren't carded.

## Red flags

- **No evidence of its own.** No backtest, no trade log, no sample size. Every worked chart is a winner. The only losing example is staged used to argue for top-down analysis.
- **Levels drawn after the fact.** S/R lines, range boundaries, Fib legs and trendlines are drawn on finished charts, often using touches that come after the signal (e.g. the range charts on pp. 104 and 128). Tolerances must be fixed before testing, and swings used only once confirmed (F-1).
- **Direction depends on hindsight.** The same harami, inside bar or engulfing counts as a reversal at the top and a continuation during the trend (pp. 18, 41, 138). You only know where the top was afterwards. On p. 83 the book says a failed signal doesn't mean the analysis was wrong, which makes the claims impossible to disprove.
- **Unsourced statistics and authority claims.**
  - Homma's supposed $10 billion fortune (p. 4).
  - An uncited claim that research confirms high predictive value (p. 14).
  - Trends 30% of the time and ranges more than 70% (pp. 53, 125).
  - Uncited studies on 2% risk (p. 135).
  - Bulkowski's percentages (p. 138), including one for the abandoned baby, a pattern the book never defines.
  - Reward:risk claims (above 5:1, 50 points for 400) come from single hindsight examples. The claim that a 1:2 ratio means you will always be profitable (p. 164) is false unless the win rate beats about 34% after costs.
- **Internal contradictions and typos that change the rules.**
  - Harami must close outside (p. 40) vs inside (p. 41) the mother.
  - Tweezer top called a _bullish_ reversal (p. 44); tweezer bottom near support called _bearish_ (p. 45).
  - Range long with its stop above the support level (p. 104).
  - Text says buy at demand while the chart shows a sell at supply (pp. 134–135).
  - Minimum reward:risk 2:1 (p. 133) vs 1:1 (p. 163).
  - 5-minute charts lose money (p. 70) vs 5-minute is fine for experienced traders (p. 146).
  - 10 years compiling the method (p. 4) vs more than 20 years trading it (p. 14).
  - The morning-star gap rule is copied from stock-market texts; it can't occur in 24/7 markets, and the book's own examples show no gaps.
- **Overfitting risk.** Five confluence types × loose near-the-level wording × several signals means almost any bar near any line can qualify. Fix F-4/F-10 tolerances up front and report results per card and per signal, not just the best combination.
