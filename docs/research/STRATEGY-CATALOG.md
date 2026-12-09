# Strategy catalog

Every tradeable idea from the team's documents in one place: grouped into families, graded, and put in test order. The full spec for each card lives in its source file under [`sources/`](sources/); this page is the map.

## 1. Inventory

| Source                                                                                                      | Cards                                  | Testability A / B / C | Notes                                                                              |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| Team journal + checklist ([`sources/team-journal-and-checklist.md`](sources/team-journal-and-checklist.md)) | 1 (TEAM-01)                            | 0 / 1 / 0             | the team's own method; settings are our interpretation until confirmed             |
| _Part 1 to Crypto Trading_ ([`sources/crypto-part1.md`](sources/crypto-part1.md))                           | 17 (CR-01…17)                          | 0 / 14 / 3            | 2022 Taglish beginner book for Binance; **the scan is only book pp. 1–112 of 355** |
| _Price Action Trading Secrets_ ([`sources/price-action-secrets.md`](sources/price-action-secrets.md))       | 15 (PA-01…15)                          | 2 / 13 / 0            | PA-09 and PA-12 are borderline C                                                   |
| _The Candlestick Trading Bible_ ([`sources/candlestick-bible.md`](sources/candlestick-bible.md))            | 15 (CB-01…15) + 16 pattern definitions | 0 / 14 / 1            | pattern table (P-01…P-16) feeds our candlestick detector                           |
| _Trading in the Zone_ ([`sources/trading-in-the-zone.md`](sources/trading-in-the-zone.md))                  | 15 principles (TZ-01…15)               | —                     | no setups; becomes operator and harness rules                                      |
| **Total**                                                                                                   | **48 strategy cards**                  | **2 / 42 / 4**        |                                                                                    |

**What the sources have in common:** none of the books contains a real backtest. Every example is a hand-picked winning chart with levels drawn after the fact, and every win-rate or R:R claim is unsupported. That doesn't make the ideas worthless; it makes them **hypotheses**. It also means the books' rules were fixed long before we look at crypto data, which makes them close to pre-registered. We should keep that advantage by not tuning them heavily.

## 2. Families — test the idea once, not 48 times

Many cards are the same idea told by different authors. Testing each card separately would multiply our trial count (and our chance of a lucky fluke). So each family gets **one canonical spec**, and the card-specific details become switchable variants inside it.

| #       | Family                                      | Cards                                    | Canonical spec (summary)                                                                                                                                                                               | Spot long-only?             |
| ------- | ------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| **F1**  | Trend pullback to a level + reversal candle | PA-01, CB-01, CB-03, CB-04, CB-05, CR-04 | trend filter → pullback into an S/R zone (or Fib 50–61.8% / trendline) → pin bar or engulfing → enter next open (or 50% limit) → stop beyond pattern/zone (~1 ATR) → target the next level, min 2R     | yes (long side)             |
| **F2**  | Moving-average pullback                     | **TEAM-01**, PA-10, CB-02, CR-01, CR-02  | MA stack defines trend → price pulls back to the MA (8/21, 21, 50, 200 by variant) → trigger (candle / Stoch cross / Heikin Ashi flip / RSI(2) extreme) → stop at swing or ATR → 2R or trailing        | yes                         |
| **F3**  | Range-edge reversal                         | PA-02, CB-10, CB-11, CR-07               | range with ≥ 2 touches per side → reversal candle at the edge (optionally a Bollinger false break) → target the opposite edge; CR-07 adds a 24-bar time stop                                           | yes (buy support)           |
| **F4**  | False breakout / trap                       | PA-04, CB-09, CB-13, CR-13               | price pierces a level or mother bar, then closes back inside → fade it → stop past the spike → target the next level / opposite boundary                                                               | yes (failed breakdowns)     |
| **F5**  | Breakout + retest                           | PA-11, CB-12, CR-08, CB-08, PA-07        | close through a level → retest of the flipped level → rejection candle (or inside-bar break) → stop beyond the flipped zone                                                                            | yes                         |
| **F6**  | Compression breakout                        | PA-06, PA-08, CB-07, CR-10, CR-05, PA-09 | tight box / inside bar / low-volume base under a level → stop order through it (volume confirmation in CR-10) → stop at the other side → ATR trail or opposite zone                                    | yes                         |
| **F7**  | Fresh supply/demand zone                    | CB-06, CR-09                             | zone = small base + departure ≥ 2 ATR → trade the **first** return only                                                                                                                                | yes (demand)                |
| **F8**  | Volume-signal reversal/continuation         | CR-11, CR-12                             | small-body candle on a volume spike → next bar decides reversal (CR-11) or continuation (CR-12)                                                                                                        | partly                      |
| **F9**  | Multi-timeframe                             | PA-05, CB-14, CR-06                      | higher-timeframe level or pattern + lower-timeframe trigger (CR-06: yesterday's daily bullish pattern → buy today's open, exit before the daily close)                                                 | CR-06 yes; others two-sided |
| **F10** | Counter-trend                               | PA-03, PA-12                             | hammer at the last swing low against the trend; PA-12 = growing pullback candles at an HTF level                                                                                                       | PA-03 yes                   |
| **F11** | Plain systematic                            | PA-13, PA-14                             | PA-13: prior-day high/low stop-and-reverse (always in the market); PA-14: new 200-day high above the 200 SMA, 20% trailing stop                                                                        | PA-14 yes                   |
| **F12** | Long-horizon crypto                         | CR-14, CR-15                             | CR-14: halving-cycle DCA (fitted to 2–3 cycles); CR-15: buy new Launchpad listings after hour one and hold                                                                                             | yes, but see "parked"       |
| **—**   | Filters & overlays (not standalone)         | PA-15, CR-03, CR-17, CB-15, CR-16        | PA-15: market-stage classifier (200 MA slope); CR-03: Bollinger take-profit overlay; CR-17: BTC/USDT dominance regime; CB-15: doji/star/harami/tweezer patterns as _features_; CR-16: order-book walls | —                           |

## 3. Test queue

Ranked by:

1. how mechanical the card is;
2. whether the building blocks exist or are cheap;
3. whether it runs on MEXC spot long-only;
4. how many cards it covers;
5. whether it trades often enough to give a real sample.

### Wave 0 — baselines and engine checks (build first)

| ID        | What                                             | Why first                                                                              |
| --------- | ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| BASE-1    | Buy & hold, per coin                             | the bar every long strategy must clear                                                 |
| BASE-2    | Random entry (placebo)                           | the 95th-percentile gate in the protocol                                               |
| BASE-3    | EMA 50/200 trend filter (long above, flat below) | if complex setups can't beat this, complexity isn't paying                             |
| **PA-14** | 200-day high + 20% trailing stop                 | grade **A**, OHLC-only, classic trend following: a perfect engine smoke test           |
| **PA-13** | Prior-day high/low stop-and-reverse              | grade **A**; tests stop-order fills; doubles as a trend vs mean-reversion regime label |

### Wave 1 — the team's method and its family (F2)

| ID            | Why                                                                                       | Needs                                            |
| ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| **TEAM-01**   | it's what the team actually trades                                                        | EMA, Stochastic, Heikin Ashi; confirmed settings |
| CB-02 / PA-10 | the same idea with SMA 8/21 and 50/200, a natural comparison against TEAM-01              | SMA, candlestick detector                        |
| CR-02         | EMA 9/21/34 + RSI(2) scalp on 5m: lots of trades, so a fast read on whether costs kill it | 5m data, EMA; RSI exists (period param)          |

### Wave 2 — level pullbacks (F1) and zones (F7)

F1 canonical spec, with variants as switches: pattern = pin | engulfing | either; confirmation = none | next-candle (CR-04); entry = next open | 50% limit; location = Alertrade zone | Fib band | trendline. Then CB-06 / CR-09 fresh zones.
_Reuses Alertrade's zones, swings and ATR; needs the candlestick detector._

### Wave 3 — breakouts (F5, F6)

CB-07 inside-bar breakout → PA-06 buildup breakout → F5 breakout-retest → CR-10 base breakout with volume.
_Needs stop-order fills, an ATR trailing stop, and box/range detection._

### Wave 4 — ranges and traps (F3, F4)

PA-02 / CB-10 range reversal (+ CB-11 Bollinger variant) → F4 false-breakout fade (PA-04, CB-09, CB-13, CR-13).

### Wave 5 — volume, multi-timeframe, counter-trend (F8, F9, F10)

CR-06 daily-pattern intraday long (simple and spot-friendly) → CR-11/12 volume signals → PA-05, CB-14 (need weekly timeframe) → PA-03.

### Parked

| ID    | Why parked                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------ |
| CB-15 | the book says never trade these alone; used as **features** inside F1 instead                          |
| CR-14 | fitted to 2–3 halving cycles: too few samples to test meaningfully                                     |
| CR-15 | needs historical listing data, and "today's survivors" bias makes it untestable without delisted coins |
| CR-16 | no historical order-book data                                                                          |
| CR-17 | needs BTC.D / USDT.D history; could return later as a regime filter                                    |
| PA-12 | one example in the book, no stop or target                                                             |
| SMC-01 | a community signal bot's IDM → BOS → 0.382-fib method (the review stays outside the repo). It's an F5-style break-and-retest, and F5 already failed Stage 1 (+0.10R). Its short live record was 1 win and 18 losses, and it needs 4+ interpreted parameters. **Revisit only if** F5 long-only passes on `binance-top30-pit` (then as an F5 entry variant inside the robustness check, not a new trial), or if the bot shows ≥ 50 live trades on 1H+ with positive R. |

## 4. Building blocks to add

| Block                                                                 | Used by                                                          | Status                                                 |
| --------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| SMA / EMA                                                             | TEAM-01, PA-06, PA-10, PA-14, PA-15, CB-02, CR-01, CR-02, BASE-3 | missing                                                |
| Stochastic (14,3,3)                                                   | TEAM-01                                                          | missing                                                |
| Heikin Ashi                                                           | TEAM-01                                                          | missing                                                |
| MACD (5,35,5)                                                         | CR-01                                                            | missing                                                |
| Bollinger (20,2) / (21,2)                                             | CB-11, CR-03                                                     | missing                                                |
| RSI(2)                                                                | CR-02                                                            | **exists** (`rsiSeries` with period 2)                 |
| ATR, swings, structure, S/R zones, FVG, order blocks, relative volume | most F1/F5/F7 cards                                              | **exists** in `packages/core`                          |
| Candlestick detector (P-01…P-16)                                      | F1, F3, F4, F5, F9, CB-15                                        | missing — spec is ready in `candlestick-bible.md`      |
| Range / box / base detector                                           | F3, F4, F6, CR-10                                                | missing                                                |
| Fibonacci retracement helper                                          | CB-04, PA-09                                                     | missing                                                |
| Trendline fitter                                                      | CB-05, CR-08                                                     | missing                                                |
| Fresh-zone tracker (first return only)                                | CB-06, CR-07, CR-09                                              | partial (`market-zones.ts` has zones, not "freshness") |
| Weekly timeframe                                                      | CB-14, CR-09, top-down analysis                                  | missing in `market-zones.ts`                           |
| Engine: stop/limit fills, ATR trailing, time stops, partial exits     | F5, F6, CR-07, PA-13                                             | to build (P2)                                          |

## 5. Conflicts and traps found

| Issue                                                                                                                                                                                                                                         | Where                               | What we do                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Swing points look ahead.** `findSwingPoints` (lookback 5) checks the 5 bars _after_ each candidate, so a swing is only knowable 5 bars later                                                                                                | `packages/core/src/market.ts`       | the engine only exposes a swing to strategies once `t ≥ swingIndex + lookback`; add a regression test for it |
| **Touch count.** `scoreZone` adds 15 points per touch (more touches = stronger); Price Action Secrets says repeated tests _weaken_ a level; the Candlestick Bible requires ≥ 2 touches to call something a range                              | `packages/core/src/market-zones.ts` | A/B it inside F1/F3: fresh vs many-touch zones. Don't change the scanner until the data says so              |
| **Risk % disagrees across sources.** Team: 2% risk + "0.5% margin"; Price Action: 1%; crypto book: 1–5% and futures margin at 80% of balance ÷ leverage (dangerous)                                                                           | all                                 | backtests report in **R**; live sizing defaults to **1% risk** until the team decides                        |
| **Minimum R:R disagrees.** Candlestick Bible says 2:1 in one place and 1:1 in another; Price Action allows 0.8R to the first obstacle                                                                                                         | CB, PA                              | min R:R is a swept parameter (1.0 / 1.5 / 2.0)                                                               |
| **Book errors that would flip logic if coded literally:** shooting star described as a long signal; harami "inside vs outside"; swapped tweezer directions; a range-long stop placed above support; a demand example whose chart shows a sell | CR, CB                              | the extractions code the corrected (mirrored) logic and flag each correction                                 |
| **No gaps in 24/7 crypto.** Star patterns' gap rule and engulfing's open-vs-close rule assume session markets                                                                                                                                 | CB                                  | gap rules dropped; engulfing uses an open-near-prior-close tolerance (in the pattern table)                  |
| **Shorts can't run on MEXC spot**                                                                                                                                                                                                             | ~half the cards                     | short sides are backtested as signals; live = long-only until futures                                        |
| **The team's method isn't in the course scan**                                                                                                                                                                                                | TEAM-01 / CR                        | ask the team for book pp. 113–355 (Execution, Cheat Sheet, Risk Management, Market Structure)                |

## 6. Operator rules (from Trading in the Zone, applied)

These sit on top of every strategy. Full list in [`sources/trading-in-the-zone.md`](sources/trading-in-the-zone.md).

1. **Spec before trades.** Nothing outside a strategy's written spec may trigger, veto or change a trade.
2. **Size from the stop.** Know the worst case before a block of trades: 20 straight losses at 2% is about −33%. If that's unacceptable, lower the risk %; don't tighten stops.
3. **The 3-losses-per-day rule is enforced in the bot and in the backtest**, so live trading comes from the same distribution as the test.
4. **Override policy.** On a bot account a human may only pause entries or flatten and halt. Every override is logged with a reason.
5. **Losing streaks get a pre-agreed response.** Inside the Monte Carlo range, change nothing. Past the 95th percentile, halve risk. Past the 99th, the strategy goes back to research.
