# Part 1 to Crypto Trading — strategy extraction

Source file: `Part 1 to Crypto Trading.pdf` (59 PDF pages, image scan, read visually in full).

## Overview

- **What it is:** a self-published Filipino trading "module" (a printed book) by the author "MB" (Master Buten), put together with two former mentees. It grew out of free group chats and Telegram posts. It is written in Taglish (Tagalog + English). This PDF is a phone/scanner capture of the **first 112 printed pages** (two book pages per PDF page) plus the **full book table of contents**. The whole book runs to p. 355. It was written in mid-2022: the examples are dated Feb–Aug 2022, BTC is around $19–40k, and the next halving is still "expected".
- **Audience:** complete beginners. It explains what crypto is, sets up a Binance account, then moves on to trading. It includes the author's Binance referral code.
- **Worldview:** technical analysis built on "confluence" (several weak signals stacked together). BTC halving-cycle timing is used for investing. Volume is the main confirmation ("volume is the king"). BTC is assumed to drive ~90% of altcoins. The book stresses always trading with a game plan, a stop loss and a set R:R, and spends a lot of pages on psychology.
- **Markets / venue:** Binance spot and **USDⓈ-M perpetual futures** (COIN-M is covered briefly), funded in PHP through GCash/P2P. Charts come from the Binance app and TradingView. Example symbols: BTC, ETH, BNB, TRB, FTM, EGLD, XMR, TRX, ATOM.
- **Timeframes:** 1m to 1M. Its style table maps scalping → 1m/5m/15m, day trading → 15m/1H/4H, swing → 1H/4H/1D, and position → 1D/1W/1M.
- **Biggest caveat:** the chapters that most likely hold the team's method are **not in this PDF**. These are: Trading Execution (primary/signal/execution trend, book pp. 141–179), the R:R Q&A (180–182), the entry/stop/target cheat sheet (183–194), chart patterns (195–220), reversal signs (221–243), the Trading Game Plan (244–275), Risk Management (328–344), Smart Money Concept (347) and Market Structure (348–355). We need "Part 2+" before TEAM-01 can be finalised.

**Page mapping:** for PDF page _p_ ≥ 4, the left book page is 2*p* − 7 and the right is 2*p* − 6 (e.g. PDF 42 = book 77–78). Citations below read "book p. X (PDF p. Y)".

### What the 59 pages cover

| PDF pp. | Book pp. | Section                                                                                                                                                                                                                          |
| ------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–3     | —        | Full-book table of contents (pp. 1–355), "About the module", disclaimer                                                                                                                                                          |
| 4–9     | 1–12     | What crypto is; glossary: ATH/ATL, arbitrage, bull/bear, long/short, CME gap, cut loss, DCA, FA, market cap tiers, dominance, whales, support/resistance, stop loss, supply/demand zone, TA, trendlines, volatility, white paper |
| 10–15   | 13–24    | BTC market cycle (4 stages / 5 phases), halving history, BTC target for the 4th halving, total crypto cap and BTC dominance math                                                                                                 |
| 16      | 25–26    | How a crypto transaction works                                                                                                                                                                                                   |
| 17–21   | 27–35    | What moves price: supply/demand, volume, Binance long/short ratio and taker buy/sell volume, order book, limit vs market orders, bid/ask/spread                                                                                  |
| 21–22   | 36–38    | Fear and greed, FOMO, the Fear & Greed Index                                                                                                                                                                                     |
| 23–24   | 39–42    | Trader vs investor; checklist before buying a first coin                                                                                                                                                                         |
| 25–28   | 43–49    | Trading styles: scalping, day, swing, position, news (with a summary table)                                                                                                                                                      |
| 28–33   | 50–60    | Binance basics, funding, wallets, deposit/withdraw, Launchpad/Launchpool, "hidden gems"                                                                                                                                          |
| 34–37   | 61–68    | Spot vs futures, order types (limit, market, stop-limit, OCO), USDⓈ-M vs COIN-M, leverage, liquidation and position-size calculation                                                                                             |
| 38–40   | 69–73    | Cross vs isolated margin, Binance settings, hedge mode vs one-way mode                                                                                                                                                           |
| 40–43   | 74–80    | Indicators: MA21, MACD 5/35/5, Bollinger 21/2, EMA 9/21/34 + RSI(2), multi-timeframe routine, drawing tools, PnL share cards                                                                                                     |
| 44–45   | 81–84    | Changing the referral code; futures order types (post-only, stop-market, trailing, TWAP); TP/SL with Mark vs Last trigger                                                                                                        |
| 46–48   | 85–89    | Ten common trader mistakes (much of the risk-management content is here)                                                                                                                                                         |
| 48–50   | 90–94    | Twelve steps to start trading                                                                                                                                                                                                    |
| 51–55   | 95–103   | Candlestick anatomy; marubozu, hammer, hanging man, shooting star, inverted hammer                                                                                                                                               |
| 55–59   | 104–112  | "How to snipe a coin": a seven-tip list, of which only tip 1 (volume) is explained. Covers volume bars, "confused volume", pullback vs reversal, false breakouts. The scan stops at p. 112.                                      |

---

## Shared definitions

### Conventions (apply to every card)

- **Candle fields:** O, H, L, C, V. `body = |C − O|`, `range = H − L`, `upperWick = H − max(O, C)`, `lowerWick = min(O, C) − L`. Green if `C > O`, red if `C < O`.
- **Bar timing:** signals are computed on **closed bars only**, and market entries fill at the **next bar's open** unless a card says otherwise. **(our interpretation)** The source repeatedly says to wait for the candle to close or for the next candle.
- **ATR** = ATR(14), Wilder smoothing. The source never mentions ATR. We use it only for buffers and tolerances. **(our interpretation)**
- **Stop buffer:** the source wants stops placed _beyond_ the level with room to breathe (book p. 87, PDF 47), with extra allowance so stop hunters don't take them out (p. 84, PDF 45). Default buffer is `0.25 × ATR` beyond the level or candle extreme. **(our interpretation)**
- **Stop trigger price:** the source prefers TP/SL triggered on **Last** price rather than Mark price (p. 84, PDF 45). So the backtest triggers stops on the traded instrument's own OHLC.
- **R** = `|entry − stop|`. "1:2" means the target sits at entry ± 2R.

### Trading-style envelopes (book pp. 44–49, PDF 25–28)

| Style     | Chart TFs (source)                  | Max holding (source)                                              | Our hard rule                  |
| --------- | ----------------------------------- | ----------------------------------------------------------------- | ------------------------------ |
| Scalp     | 1m, 5m, 15m                         | under 1 hour; the author often holds only 3–5 five-minute candles | force-exit after 12 × 5m bars  |
| Day trade | 15m, 1H, 4H (exits read off 30m/1H) | same day; holding past 24h turns it into a swing                  | force-exit after 24 × 1H bars  |
| Swing     | 1H, 4H, 1D                          | days to weeks, at most ~1 month                                   | force-exit after 180 × 4H bars |
| Position  | 1D, 1W, 1M                          | months to years                                                   | no time stop                   |

### Market structure and trend (book pp. 11, 78, 93, 110)

- **Source:** an uptrend is a series of higher highs and higher lows; a downtrend is a series of lower highs and lower lows. Price action is what creates market structure. No swing parameters are given, and the dedicated Market Structure chapter (pp. 348–355) is not in this PDF.
- **Swing points:** fractal pivots with 5 bars on each side, as in the existing `findSwingPoints(candles, 5)`. **(our interpretation)**
- **Trend:** `up` if the last two swing highs **and** the last two swing lows are both rising; `down` for the mirror case; otherwise `ranging`. This is the existing `detectTrend`. **(our interpretation)**
- **"After a downtrend"** (needed by the reversal candles): trend = `down` on the signal TF, **or** `C[t] ≤ C[t−10] − 2 × ATR`. Mirror for "after an uptrend". **(our interpretation)**

### Support / resistance, zones, trendlines (book pp. 9–12, 91–92)

- **Source:**
  - Support is the floor where buyers keep stepping in; resistance is the ceiling where sellers do.
  - Both can be horizontal or sloped, and are easier to see on medium or higher TFs.
  - A **horizontal** level gets weaker with each retest, so it becomes more likely to break (pp. 9–10). A **trendline**, by contrast, becomes more reliable with more touches (p. 12). Both statements are in the source.
  - A supply/demand zone is a **box** covering the cluster of wick tips and closes around a level, not a single line (p. 10).
  - A trendline needs at least 2 touch points. "Imperfect" trendlines are acceptable if they sit near S/R (p. 92).
- **Zones (our interpretation):** use the existing multi-TF S/R zones (1D/4H/1H swing clusters in `market-zones.ts`). A bar touches a zone if `L ≤ zone.top` and `H ≥ zone.bottom`. Demand = a support zone below price; supply = a resistance zone above price.
- **Trendlines (our interpretation):**
  - A trendline is the line through the two most recent same-side swing pivots, valid if no close crossed it between them.
  - Touch tolerance is `0.25 × ATR`.
  - A breakout is a close beyond the line by at least `0.1 × ATR`.

### Moving averages

- **MA21:** `SMA(close, 21)`. Binance's "MA" is a simple average. The source also mentions variants of 55, 100 and 200 (p. 75, PDF 41).
- **"Respected" MA** (pp. 75, 77): candles stay on one side of the MA and keep extending in the trend direction. Our rule: at least 8 of the last 10 closes are on the trend side. **(our interpretation)**
- **EMA ribbon:** EMA 9 (green), EMA 21 (yellow), EMA 34 (violet) (p. 77, PDF 42). "Stacked down" means `EMA9 < EMA21 < EMA34`; "stacked up" is the mirror. **(our interpretation of "trending")**
- **"Bigger moving averages" on higher TFs** (position trading, p. 48): not specified. We use SMA100 and SMA200 on 1W. **(our interpretation)**

### Oscillators

- **RSI(2):** overbought ≥ 90, oversold ≤ 10 (p. 77, PDF 42).
  - The text writes "RSI2". The label in the screenshot is illegible, but the plotted line swings extremely fast, and 90/10 are the classic 2-period RSI thresholds. So we read it as **period 2**. **(our interpretation)**
- **Generic "overbought/oversold RSI"** (pp. 48, 100–103): no settings are given, so we use RSI(14) with 70/30. **(our interpretation)**
- **MACD:**
  - The default is 12/26/9. The author uses **5/35/5** (fast EMA 5, slow EMA 35, signal 5), which he says is more sensitive and not right for every coin or TF (pp. 75–76, PDF 41).
  - **Bull state** in the source: the yellow line sitting above. We read that as the MACD line (Binance "DIF", drawn yellow) above the signal line ("DEA"). **(our interpretation)**
  - **Cross:** the sign of `MACD − signal` changes on a closed bar.
- **Bollinger Bands:** the source writes "21,2,2". We read it as an SMA21 mid band with ±2 standard deviations (population σ, as on TradingView). The source says the mid band acts like MA21 (p. 77). **(our interpretation of the notation)**
- **KDJ** (a Stochastic variant) is listed as available, but the author says he doesn't use it (p. 74, PDF 40).

### Volume (book pp. 30, 105–112, PDF 18, 56–59)

- **Volume average (VMA):** the yellow MA on the volume pane; no period is given. We use `VMA = SMA(V, 20)`, which is the existing `DEFAULT_VOLUME_LOOKBACK`. **(our interpretation)**
- **Volume bar colour** = candle colour.
- **Thresholds (our interpretation):**
  - "Above average": `V > VMA`.
  - A "long bar" or "spike": `V ≥ 1.5 × VMA`.
  - "Below average" / low volume: `V < VMA`.
- **Inclining red (green) bars:** at least 3 consecutive red (green) candles with non-decreasing volume, the last one above VMA. **(our interpretation)**
- **Confused volume** (a term the author made up, p. 107): a volume spike on a candle with a small body. Our rule: `V ≥ 1.5 × VMA` **and** `body ≤ 0.35 × range`. **(our interpretation)**
- **VF-1, volume-confirmed candle** (pp. 99–103, 108–109): reversal and momentum candles need `V > VMA` on the signal bar. A hammer at support on below-average volume is shown as a failed signal (p. 109).
- **VF-2, no longs into rising sell volume** (p. 106): don't buy while red bars are inclining; wait until red volume fades and buyers take control again. Mirror for shorts.
- **Venue:** the author notes that volume differs by exchange (Binance ≠ Bybit ≠ Coinbase), so volume rules must be computed on the venue we actually trade.

### Candlestick patterns (book pp. 96–103, PDF 51–55; p. 46)

| Pattern                         | Source description                                                            | Our numeric rule                                                                                                                                                                                            | Required context                           | Bias             |
| ------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------- |
| Marubozu                        | long solid body; little or no wick (small wicks still count)                  | `body ≥ 0.8·range` and `body ≥ 1.0·ATR`                                                                                                                                                                     | none; meaning depends on trend (see CR-05) | colour direction |
| Hammer                          | lower wick 2–3× the body, little or no upper wick; any colour, green stronger | `lowerWick ≥ 2·body`, `upperWick ≤ 0.15·range`, `body ≥ 0.05·range`                                                                                                                                         | after a downtrend or at support/demand     | bullish          |
| Hanging man                     | hammer shape at the top of an uptrend; any colour                             | same shape as hammer                                                                                                                                                                                        | after an uptrend or at resistance          | bearish          |
| Shooting star                   | upper wick 2–3× the body, little or no lower wick; red stronger               | `upperWick ≥ 2·body`, `lowerWick ≤ 0.15·range`, `body ≥ 0.05·range`                                                                                                                                         | after an uptrend or at resistance/supply   | bearish          |
| Inverted hammer                 | shooting-star shape at the bottom of a downtrend; green stronger              | same shape as shooting star                                                                                                                                                                                 | after a downtrend or at support            | bullish          |
| Doji                            | listed in the contents but **not explained** in this part                     | `body ≤ 0.1·range`                                                                                                                                                                                          | —                                          | indecision       |
| Bullish engulfing, morning star | only **named** (p. 46)                                                        | engulfing: previous bar red, current bar green, `O ≤ C[−1]` and `C ≥ O[−1]`. Morning star: bar −2 red with `body ≥ 1·ATR`, bar −1 with `body ≤ 0.3·range`, bar 0 green closing above bar −2's body midpoint | after a decline                            | bullish          |

**Confirmation rule (pp. 100–103):** never trade the pattern bar on its own; wait for the next candle. The source scales in:

- **Partial entry** when the next candle trades beyond the pattern's far end (the top for bullish patterns, the bottom for bearish ones).
- **Full entry** when another candle of the same colour follows.

The author scores green hammers and inverted hammers as stronger than red ones (and red shooting stars as stronger than green), but colour is not required.

### Filters used across cards

- **F-MTF, top-down timeframes** (p. 78, PDF 42): read the trend on 1D, 4H and 1H, then refine the entry on 4H → 1H → 15m, using at least 3 TFs. Our rule: trade only if `detectTrend(1D)` is not opposite to the trade and `detectTrend(4H)` equals the trade direction; the entry TF is 1H or 15m. **(our interpretation)**
- **F-BTC, BTC alignment** (pp. 46, 75, 104): ~90% of altcoins follow BTC, so check BTC first. For altcoin longs, require that BTC's last closed 1D candle is green **and** BTC's 1D close is above its 1D SMA21. Mirror for shorts. Skipped when the symbol is BTC itself. **(our interpretation)**
- **F-NOCHASE, wait for the pullback** (pp. 19, 31): don't chase a rally; wait for a retracement. Our rule: no long if `C > SMA21 + 2·ATR`. Mirror for shorts. **(our interpretation)**

### Team-method terms NOT defined in Part 1

Checked against the team's journal and checklist (`team-journal-and-checklist.md`):

- **EMA 50 / EMA 200:** not present. The only MAs here are SMA21 (plus 55/100/200 as passing variants) and EMA 9/21/34.
- **Stochastic:** not present. KDJ is named once, and the author says he doesn't use it.
- **Heikin Ashi:** appears only as one of several chart types in a picture (p. 95). No rules are given.
- **Session filter:** none. The only related notes are that stock-market day traders open about an hour after the open and close before the close (p. 47), and the unexplained tip that the timing of candle open/close matters a lot (p. 104).
- **2% risk, max 3 losses per day:** not present. The source gives **1–5% risk per trade**, **max 3 open futures positions**, and daily/weekly/monthly loss and win quotas **without numbers** (see the risk section).

These most likely come from the chapters that aren't in this scan (Trading Execution, Cheat Sheet, Risk Management, Market Structure). TEAM-01 stays provisional.

---

## Strategy cards

### CR-01 — MA21 trend bias + MACD(5,35,5) cross

- **Source:** "Some few indicators" — Moving Average and MACD, book pp. 75–76 (PDF 41)
- **Style:** trend-continuation (in the source it works more as a bias plus confluence than a full system; it can double as a trend gate for other cards)
- **Timeframes / markets in source:** TRB/USDT perpetual (Binance futures) on 1H and 15m. The author warns that 5/35/5 doesn't suit every coin or TF.
- **Testability:** B
- **Context filter:**
  - Long bias: candles above MA21 and making higher highs. Short bias: below MA21 and making lower lows.
  - Check BTC (F-BTC).
- **Setup:** long when `C > SMA21`, MA21 is "respected" (≥ 8 of the last 10 closes above it), and the last swing high is above the previous swing high. Mirror for shorts.
- **Entry trigger:** the source calls the yellow MACD line being above a buy opportunity and being below a sell, but says a crossover alone is not an entry. Our rule: market order at the next open after a closed bar where MACD(5,35,5) crosses above its signal **and** that bar closes green above SMA21. Mirror for shorts.
- **Stop loss:** not stated. Below the most recent swing low minus the buffer; if there is no swing within 20 bars, use `1.5 × ATR`.
- **Exit / target:** not stated. Exit on the opposite MACD cross **or** a close on the wrong side of SMA21, whichever comes first. Variant: fixed 2R.
- **Trade management:** none stated
- **Our interpretation:**
  - "Respected" means at least 8 of the last 10 closes are on the trend side.
  - The confirmation candle stands in for the source's unspecified price-action confluence.
  - Stops and exits are entirely ours.
- **Parameters to sweep:** `ma_len: 21 [10–55]` (the source's variants 55/100/200 can be tested as filters), `macd_fast: 5 [3–12]`, `macd_slow: 35 [21–40]`, `macd_signal: 5 [3–9]`, `respect_min: 8 [6–10]`, `tf: 1h [15m–4h]`, `target_R: exit-on-signal [1.5–3]`
- **Data needed:** OHLCV plus BTC OHLCV for F-BTC. Reuses: `findSwingPoints`, `detectTrend`, `atrSeries`. Missing: SMA, EMA, MACD.
- **Source's claims:** MA21 is respected on the chart; 5/35/5 crosses earlier than 12/26/9. Shown on **one** TRB 15m chart. No statistics.

### CR-02 — EMA 9/21/34 + RSI(2) pullback scalp

- **Source:** EMA paragraph, book p. 77 (PDF 42). Exit habits from Scalping, book pp. 44–45 (PDF 25–26).
- **Style:** trend-continuation
- **Timeframes / markets in source:** 5m on TRB/USDT perpetual. The author says it works best in a trending market and that you should check the higher TF before scalping.
- **Testability:** B (the entry is close to A; stop and target are borrowed from the scalping section)
- **Context filter:**
  - Short side: 5m downtrend with the EMAs stacked down and EMA34 respected (candles staying below it).
  - The higher TF (15m or 1H) must not be in an uptrend; the author notes a 5m downtrend can just be a pullback on a higher TF.
  - Mirror for longs.
- **Setup (short):**
  - The signal bar's wick reaches EMA34 (`H ≥ EMA34`) but it closes below it (`C < EMA34`).
  - `RSI(2) ≥ 90` on the signal bar.
- **Setup (long, mirror):** `L ≤ EMA34`, `C > EMA34`, `RSI(2) ≤ 10`, EMAs stacked up.
- **Entry trigger:** market order at the next bar's open.
- **Stop loss:** not stated for this setup. For a short, above the signal bar's high plus `0.1 × ATR`; for a long, below its low. The scalping section says to keep stops tight and never move them further away.
- **Exit / target:**
  - Target 2R; the author's personal scalping ratio is 1:2 (p. 44).
  - Time stop after 5 bars (he usually holds 3–5 five-minute candles); hard cap of 12 bars (scalps last under 1 hour).
- **Trade management:** exit early when a candle shows strong opposite pressure. Our rule: an opposite-colour candle with `body ≥ 1 × ATR` closes against the position.
- **Our interpretation:**
  - We define "trending" as stacked EMAs.
  - We assume RSI period 2 (see shared definitions).
  - The stop placement and the "strong opposite candle" rule are ours.
- **Parameters to sweep:** `ema_fast: 9 [5–13]`, `ema_mid: 21 [13–34]`, `ema_slow: 34 [21–55]`, `rsi_len: 2 [2–4]`, `rsi_ob: 90 [80–95]`, `rsi_os: 10 [5–20]`, `target_R: 2 [1–3]`, `time_stop_bars: 5 [3–12]`, `tf: 5m [1m, 5m, 15m]`, `htf_filter: on [on/off]`
- **Data needed:** OHLCV. Fees and slippage are decisive at 5m (model taker fees). Reuses: `rsiSeries` (already accepts any period), `atrSeries`, `detectTrend` for the higher TF. Missing: EMA; time-stop and early-exit support in the backtester.
- **Source's claims:** one TRB 5m screenshot where, the author says, following the rule would have been profitable. No statistics.

### CR-03 — Bollinger (21, 2) band-touch take-profit overlay

- **Source:** Bollinger Band paragraph, book p. 77 (PDF 42)
- **Style:** filter-only (an exit overlay for other cards)
- **Timeframes / markets in source:** TRB/USDT perpetual, 5m. The author says it applies to any TF, in both ranging and trending markets.
- **Testability:** B
- **Context filter:** an open position from another card (CR-01, -02, -04, -05, -08).
- **Setup:** BB(21, 2) on the position's TF.
- **Entry trigger:** none. The source gives no Bollinger entry, so we don't invent one.
- **Stop loss:** inherited from the parent card.
- **Exit / target:**
  - A long takes profit, or partial profit, when price touches the upper band (`H ≥ upper`); a short does the same at the lower band.
  - The source warns that in a strong trend price can ride the band, so not every touch is an exit.
- **Trade management:**
  - Partial take-profit on the first band touch.
  - Our rule: close 50% at the first touch, then exit the remainder on the first close back across the mid band.
- **Our interpretation:**
  - The 50% partial and the mid-band trail are ours.
  - "21,2,2" is read as period 21 with ±2σ.
- **Parameters to sweep:** `bb_len: 21 [14–30]`, `bb_k: 2 [1.5–2.5]`, `partial_pct: 50 [0–100]`, `trail: midband [midband, none]`
- **Data needed:** OHLCV. Reuses: none. Missing: SMA, standard deviation / Bollinger, partial exits in the backtester.
- **Source's claims:** none quantified. One illustrative chart.

### CR-04 — Hammer-family reversal with next-candle confirmation

- **Source:** Some Candlestick Patterns, book pp. 100–103 (PDF 53–55). Volume confirmation, pp. 108–109 (PDF 57–58).
- **Style:** reversal
- **Timeframes / markets in source:** any timeframe. Volume examples use ETH perpetual on 1H; the pattern figures are generic.
- **Testability:** B
- **Context filter:**
  - **Bullish (hammer, inverted hammer):** after a downtrend **and/or** inside a support or demand zone.
  - **Bearish (shooting star, hanging man):** after an uptrend and/or at resistance or supply.
  - Confluence the source lists: the candle crosses or bounces above the MA (below for bearish), volume is above average, and RSI is oversold (overbought for bearish). VF-1 and VF-2 apply.
- **Setup:** a pattern bar as defined in the shared table, with `V > VMA`.
- **Entry trigger:**
  - **Hammer / inverted hammer:**
    - Place 50% as a buy-stop at the pattern high plus one tick. It is valid for the next bar only, and the source triggers it when the next candle takes out the pattern's top.
    - Add the other 50% at the close of the next green candle within 2 bars after the trigger.
  - **Shooting star:** the mirror case, triggered when the next candle breaks the pattern low; the source's chart marks the safe entry there. Add on the next red candle.
  - **Hanging man:** wait for the next red candle to close down across the long wick. Our rule: the next bar is red with `C ≤ min(O, C)` of the hanging man; enter 100% at that close.
- **Stop loss:**
  - Hammer / inverted hammer: below the pattern low.
  - Shooting star / hanging man: above the pattern high, with room.
  - Default buffer is `0.25 × ATR`.
- **Exit / target:**
  - The source offers either an R:R target or the previous swing (the shooting-star chart targets the previous low; the hanging-man chart targets prior support).
  - Our rule: target the nearest opposite S/R zone; skip the trade if that is under 1.5R; fall back to 2R if there is no zone.
- **Trade management:** p. 109 says that if buyers show no follow-through after entry, the trade is a coin flip, so exit or tighten the stop under the nearest support. Our rule: if price hasn't reached +0.5R within 3 bars, exit at market.
- **Our interpretation:**
  - All shape thresholds (2× wick, 0.15 opposite wick).
  - "After a downtrend" is defined in shared definitions.
  - The order mechanics for partial/full entries, the hanging-man close rule, and the follow-through timer are ours.
- **Parameters to sweep:** `wick_body_min: 2 [2–3]`, `opp_wick_max: 0.15 [0.05–0.3]`, `vol_mult: 1.0 [1.0–2.0]`, `rsi_filter: off [off, RSI14<30 / >70]`, `ma_filter: off [off, close beyond SMA21]`, `entry_mode: scaled [scaled, full-on-break]`, `stop_buffer_atr: 0.25 [0–0.5]`, `min_rr: 1.5 [1–3]`, `followthrough_bars: 3 [2–5]`, `tf: 1h [15m–1d]`
- **Data needed:** OHLCV. Reuses: `market-zones.ts` zones, `findSwingPoints` / `detectTrend`, `trailingAvgVolume` / `analyzeVolume`, `rsiSeries`, `atrSeries`. Missing: candlestick pattern detection, SMA, stop-entry and scale-in orders in the backtester.
- **Source's claims:** says explicitly that the patterns are not 100% reliable. No win rate. Note that the shooting-star notes contain copy-paste errors (they say to go long, and to complete the entry on a green candle); implement the bearish mirror, not the literal text.

### CR-05 — Marubozu momentum candle (continuation, breakout, MA cross)

- **Source:** Bullish and Bearish Marubozu, book pp. 98–99 (PDF 52–53)
- **Style:** breakout / trend-continuation
- **Timeframes / markets in source:** any time frame, per the source. The figures are generic.
- **Testability:** B
- **Context filter:** depends on the variant:
  - **(a) continuation:** trend = up for a green marubozu (mirror for red).
  - **(b) breakout:** the marubozu closes beyond a descending trendline or horizontal resistance (bullish), or below an ascending triangle's support line (bearish).
  - **(c) MA:** the marubozu crosses above, or bounces off, the moving average, ideally with a volume spike.
- **Setup:** a marubozu as defined in the shared table, with `V ≥ 1.5 × VMA` for variants (b) and (c).
- **Entry trigger:** market order at the next open after the marubozu closes.
- **Stop loss:** below the marubozu low (the source's option for careful traders), or below the nearby support zone (its chart marks the safe stop under support). Mirror for shorts.
- **Exit / target:** exit before the next resistance and use R:R. Our rule: target the bottom of the next opposite zone minus the buffer; minimum 1.5R, otherwise skip.
- **Trade management:** none stated
- **Our interpretation:**
  - The marubozu thresholds.
  - Which MA (SMA21, the book's main MA).
  - The 1.5× volume spike.
  - Splitting the setup into three variants.
  - The reversal reading (a marubozu after a run of opposite candles) is described but left untested, because the source treats it as weaker.
- **Parameters to sweep:** `variant: a [a, b, c]`, `body_pct: 0.8 [0.7–0.95]`, `body_atr: 1.0 [0.8–2.0]`, `vol_mult: 1.5 [1.0–2.5]`, `ma_len: 21 [9–55]`, `stop: candle_low [candle_low, zone]`, `min_rr: 1.5 [1–3]`
- **Data needed:** OHLCV. Reuses: zones, swings, `structure-events.ts` (a BOS can stand in for the variant (b) breakout), volume, ATR. Missing: candlestick detection, SMA, trendline / triangle fitting.
- **Source's claims:** the candle after a marubozu is usually the same colour. This is a cheap statistic to verify before building anything. Not evidenced.

### CR-06 — Daily bullish pattern → next-day intraday long

- **Source:** Day Trade, book p. 46 (PDF 26); watchlist note, p. 47 (PDF 27)
- **Style:** reversal (a one-day follow-through on a daily reversal pattern)
- **Timeframes / markets in source:** a 1D signal executed intraday on altcoins, with a BTC daily check.
- **Testability:** B
- **Context filter:** BTC's previous daily candle must also be a bullish pattern; the author's advice, since ~90% of alts follow BTC. The watchlist is built before the daily close.
- **Setup:** the previous closed 1D candle is a hammer, a bullish engulfing, or a morning star.
- **Entry trigger:** market buy at the new daily candle's open (00:00 UTC on Binance). The source's stock-market note suggests a variant one hour after the open.
- **Stop loss:** not stated. Below the pattern's low (the lowest low of the pattern bars).
- **Exit / target:** close the position before the daily candle closes. Our rule: market exit at 23:55 UTC.
- **Trade management:** none stated
- **Our interpretation:**
  - The pattern definitions (only named in the source).
  - UTC midnight as the session boundary.
  - The stop.
  - "BTC bullish pattern" can be tested strict (same pattern list) or loose (BTC daily green).
- **Parameters to sweep:** `patterns: {hammer, engulfing, morning_star} [subsets]`, `entry_delay_h: 0 [0–4]`, `exit_before_close_min: 5 [5–180]`, `btc_filter: strict [strict, loose, off]`, `stop: pattern_low [pattern_low, none]`
- **Data needed:** 1D OHLCV for signals, intraday bars (≤ 1H) to simulate the stop, BTC 1D, and a UTC session clock. Reuses: `detectTrend` for the optional prior-decline check. Missing: candlestick patterns (hammer, engulfing, morning star) and a time-of-day/session utility.
- **Source's claims:** none.

### CR-07 — 1H demand-zone bounce with a 24-bar time stop

- **Source:** Day Trade example, book p. 46 (PDF 26)
- **Style:** range
- **Timeframes / markets in source:** 1H on FTM/USDT.
- **Testability:** B
- **Context filter:** price is at a 1H support/demand zone, with a supply zone above to cap the target. F-BTC applies for alts.
- **Setup:** a bar touches a demand zone (`L ≤ zone.top`).
- **Entry trigger:** the source just says to enter at the demand zone. Our rule: buy at the next open after a bar touches the zone **and** closes green, **and** its close is ≥ `zone.bottom`. Variant: a resting limit buy at `zone.top`.
- **Stop loss:** below the demand zone (shown on the chart), with the buffer.
- **Exit / target:** exit before the supply zone, and in all cases within 24 one-hour candles. The source adds that exiting after 4, 6 or 8 hours is fine if you're happy with the profit. Our rule: TP at `supply.bottom − buffer`; force-exit after 24 bars.
- **Trade management:** none stated beyond the time stop
- **Our interpretation:**
  - The green-close confirmation.
  - The limit variant.
  - The buffer.
  - Using our zone engine for "demand zone".
- **Parameters to sweep:** `max_hold_bars: 24 [4–24]`, `confirm: green_close [none, green_close]`, `zone_tf: 1h [1h, 4h]`, `stop_buffer_atr: 0.25 [0–0.5]`, `min_rr: 1.5 [1–3]`
- **Data needed:** 1H OHLCV. Reuses: `market-zones.ts` (1H/4H zones, `scoreZone`), ATR; FVGs or order blocks could serve as alternative demand definitions. Missing: time-stop exits in the backtester.
- **Source's claims:** none.

### CR-08 — 4H breakout-and-retest swing

- **Source:**
  - Swing Trade, book p. 47 (PDF 27).
  - Trendline breakout with confirmation, p. 12 (PDF 9).
  - Stop-limit orders for breakouts, pp. 64, 82 (PDF 35, 44).
- **Style:** breakout
- **Timeframes / markets in source:** 4H on EGLD/USDT (a triangle breakout). Swing trades run on 1H–1D and last days to weeks; the example lasted about 42 four-hour candles (~7 days).
- **Testability:** B (the trendline drawing has to be automated)
- **Context filter:** a resistance line: a descending trendline (≥ 2 touches; the p. 12 example breaks on the 4th touch of a falling channel), a triangle's upper edge, or a horizontal resistance.
- **Setup:** a 4H close above the line by at least `0.1 × ATR`.
- **Entry trigger:**
  - The source waits for a retest that confirms, then enters after confirmation.
  - Our rule: within 10 bars of the breakout, a bar's low comes within `0.25 × ATR` of the broken line and the bar closes back above it; buy at the next open.
  - Variant (pp. 64, 82): no retest; a stop-limit buy just above the breakout level.
- **Stop loss:** in the stop-loss area just under the breakout/retest. Our rule: below the retest low minus the buffer.
- **Exit / target:** take profit before the previous resistance. Our rule: TP at the bottom of the next resistance zone minus the buffer.
- **Trade management:** none stated. The p. 111 volume rule (CR-13) can be layered on as a breakout-quality filter.
- **Our interpretation:**
  - Line construction.
  - The retest window and tolerance.
  - The breakout threshold.
  - The stop placement.
- **Parameters to sweep:** `line: trendline [trendline, horizontal, triangle]`, `min_touches: 2 [2–4]`, `retest_window: 10 [3–20]`, `retest_tol_atr: 0.25 [0.1–0.5]`, `entry: retest [retest, stop_on_break]`, `require_breakout_vol: on [on/off]`, `tf: 4h [1h–1d]`
- **Data needed:** OHLCV. Reuses: swings, zones, `structure-events.ts` (BOS), volume. Missing: trendline and triangle fitting, a retest state machine, stop-limit entries.
- **Source's claims:** none quantified (one annotated example).

### CR-09 — Weekly demand-zone position trade, exit on RSI overbought or historical resistance

- **Source:** Position trade, book p. 48 (PDF 27)
- **Style:** reversal
- **Timeframes / markets in source:** BTC/USDT weekly (1D/1W/1M in general); holds last months to years.
- **Testability:** B (but the sample is tiny: a handful of trades per asset)
- **Context filter:** bear-market conditions; the source says position traders usually enter during a bear market. Price is at a historical support/demand zone or at "bigger MAs" on the higher TF.
- **Setup:** a weekly bar touches a 1W demand zone, **or** touches SMA100/SMA200 (weekly) from above.
- **Entry trigger:** not specified beyond entering at the zone. Our rule: buy at the next weekly open after a weekly close back above the zone top or the MA. Variant: DCA in equal tranches while price is inside the zone.
- **Stop loss:** none stated. Test both no stop (investment-style) and a weekly close below `zone.bottom − 1 × ATR(1W)`.
- **Exit / target:** exit when weekly RSI is overbought, or at historical resistance, a supply zone, or the ATH. Our rule: RSI(14, 1W) ≥ 70, or a touch of the nearest 1W supply zone.
- **Trade management:** none stated
- **Our interpretation:**
  - "Bigger MAs" = SMA100/200.
  - RSI 14/70.
  - The weekly zone engine.
  - The confirmation close.
- **Parameters to sweep:** `ma_len: 200 [50–200]`, `rsi_len: 14 [7–21]`, `rsi_ob: 70 [65–85]`, `entry: close_back_above [close_back_above, dca_in_zone]`, `stop: none [none, weekly_close_below]`
- **Data needed:** weekly OHLCV with a long history (Binance BTCUSDT only starts in 2017; Bitstamp BTCUSD goes back to 2011). Reuses: `clusterSwingsIntoZones` (zones would need a 1W timeframe added), `rsiSeries`. Missing: 1W zones, SMA.
- **Source's claims:** none quantified.

### CR-10 — Supply/demand base breakout with volume confirmation (drop-base-drop / drop-base-rally / rally-base-rally)

- **Source:** the "Demand and Supply (Drop, Base, Rally) — execution with volume confirmation" schematic, book p. 30 (PDF 18)
- **Style:** breakout
- **Timeframes / markets in source:** a schematic drawn over a TradingView chart; no TF given.
- **Testability:** B
- **Context filter:** a base forms inside, or at the edge of, a supply or demand zone.
- **Setup:** the schematic shows three legs, each with a volume condition:
  - **Leg-in** impulse: for a drop, red volume bars spike above average; for a rally, green bars do.
  - **Base:** a sideways cluster whose volume bars are **below** average.
  - **Leg-out:** a break of the base in the impulse direction.
  - Three instances are drawn: drop-base-drop at supply (short), drop-base-rally at demand (long), and rally-base-rally breaking up through supply (long).
- **Entry trigger:** the entry point is drawn just beyond the base (below it for shorts, above it for longs). Our rule: a stop order one tick beyond the base's extreme. Variant: entry on the first close beyond the base.
- **Stop loss:** on the opposite side of the base (drawn that way in all three cases), plus the buffer.
- **Exit / target:** the next opposite zone (the drop-base-drop short targets the demand zone; the drop-base-rally long targets the supply zone). The R:R labels drawn on the chart look like 1:1 to 1:3 but are illegible in the scan. Our rule: TP at the next opposite zone; skip if under 1.5R.
- **Trade management:** none stated
- **Our interpretation:**
  - Leg-in: at least 3 bars with a net move ≥ `2 × ATR`, and at least 2 bars with `V > VMA` in the leg's colour.
  - Base: 3–8 bars whose total high–low range ≤ `1.5 × ATR`, with mean volume < VMA.
  - Leg-out confirmation for longs: the breakout bar is green with `V > VMA`.
- **Parameters to sweep:** `legin_atr: 2 [1.5–3]`, `base_min: 3 [2–5]`, `base_max: 8 [5–15]`, `base_range_atr: 1.5 [1–2.5]`, `vol_mult_leg: 1.0 [1.0–2.0]`, `entry: stop [stop, close_beyond]`, `min_rr: 1.5 [1–3]`, `tf: 1h [15m–4h]`
- **Data needed:** OHLCV. Reuses: `market-zones.ts`, `order-blocks.ts` (a closely related idea, so compare against it), `volume.ts`, ATR. Missing: a base/impulse (DBD/DBR/RBR) detector.
- **Source's claims:** none. Idealised schematic only.

### CR-11 — Confused-volume reversal

- **Source:** Confused volume, book p. 107 (PDF 57); reversal using volume bars, p. 111 (PDF 59)
- **Style:** reversal
- **Timeframes / markets in source:** BNB/BUSD (examples look like 15m and 1D), ETH perpetual 15m.
- **Testability:** B
- **Context filter:** variant (a), exhaustion: a prior downtrend (or a prior uptrend for the mirror). Variant (b), trend end: an established uptrend with higher highs and higher lows (mirror for a downtrend).
- **Setup:**
  - **(a)** After a downtrend, a red confused-volume bar appears (heavy selling absorbed by buyers). The source rates the chance of an upward reversal as high. Mirror: a green confused bar after an uptrend points to a reversal down.
  - **(b)** In an uptrend, a red confused-volume bar appears, **then** the next bar is red with `V > VMA`. Rising multiple red bars (inclining) strengthen the signal.
- **Entry trigger:**
  - (a) Not specified. Our rule, using the book's general wait-for-the-next-candle principle: long at the close of the first bar that closes above the confused bar's high, within 3 bars.
  - (b) Short at the close of the confirming red bar.
- **Stop loss:** not stated. (a) Below the confused bar's low minus the buffer. (b) Above the highest high of the last 5 bars plus the buffer.
- **Exit / target:** not stated. Our rule: 2R, or the nearest opposite zone if that is closer and ≥ 1.5R.
- **Trade management:** none stated
- **Our interpretation:**
  - The whole numeric definition of "confused".
  - The confirmation windows.
  - Stops and targets.
  - We ignore an ambiguous side-note on p. 108 about a green volume bar on a red candle. Volume colour normally equals candle colour, so it can't be coded as written.
- **Parameters to sweep:** `vol_mult: 1.5 [1.2–3.0]`, `body_max: 0.35 [0.2–0.5]`, `confirm_window: 3 [1–5]`, `variant: b [a, b]`, `require_inclining: off [on/off]`, `target_R: 2 [1.5–3]`, `tf: 15m [5m–4h]`
- **Data needed:** OHLCV with reliable volume from the traded venue. Reuses: `analyzeVolume` (its "climax" level is close to a spike), `trailingAvgVolume`, `detectTrend`; `falling-knife.ts` can serve as the context for variant (a). Missing: the small-body + spike detector and a consecutive-bar volume-slope check.
- **Source's claims:** says reversal odds are high. Not quantified. The term is the author's own and the examples are hand-picked.

### CR-12 — Confused-volume pullback → trend continuation

- **Source:** "How to tell a pullback using the volume bar indicator", book p. 110 (PDF 58)
- **Style:** trend-continuation
- **Timeframes / markets in source:** ETH perpetual on 5m and 15m, with a rising trendline drawn under higher lows.
- **Testability:** B
- **Context filter:** an uptrend (higher highs and higher lows); mirror for downtrends.
- **Setup:**
  - A red confused-volume bar appears inside the uptrend.
  - **Variant 1:** the next bar's volume is **below** VMA, whatever its colour. The source reads this as a small pullback only and a likely bullish continuation.
  - **Variant 2:** after the confused bar, green volume bars rise (inclining green), which the source calls a stronger market.
- **Entry trigger:** not specified. Variant 1: long at the close of the first bar within 5 bars that closes above the confused bar's high. Variant 2: long at the close of the 2nd consecutive green bar with rising volume.
- **Stop loss:** not stated. Below the lowest low since the confused bar, or below the last swing higher low, whichever is lower, minus the buffer.
- **Exit / target:** not stated. The previous swing high if ≥ 1.5R, else 2R. Variant: trail the stop under each new higher low.
- **Trade management:** none stated
- **Our interpretation:**
  - The confused-bar definition.
  - The windows.
  - The stops, targets and trailing rule.
- **Parameters to sweep:** `vol_mult: 1.5 [1.2–3.0]`, `body_max: 0.35 [0.2–0.5]`, `variant: 1 [1, 2]`, `trigger_window: 5 [2–8]`, `exit: target [target, trail_hl]`, `tf: 15m [5m–1h]`
- **Data needed:** OHLCV. Reuses: `findSwingPoints` / `detectTrend`, `trailingAvgVolume`, ATR. Missing: the confused-volume detector (shared with CR-11) and trailing stops in the backtester.
- **Source's claims:** says the continuation chance is high. Not quantified.

### CR-13 — Breakout volume check / false-breakout fade

- **Source:** "How to tell a false breakout using the volume indicator", book pp. 111–112 (PDF 59)
- **Style:** breakout (as a validation filter) / reversal (as a fade)
- **Timeframes / markets in source:** unlabelled charts showing a resistance breakout.
- **Testability:** B
- **Context filter:** a breakout of a resistance level or zone.
- **Setup:**
  - **Step 1, the breakout:** the breakout bar(s) are long green bars with `V > VMA`, showing heavy buying.
  - **Step 2, weak follow-through:** the next volume bars come in **below** average, which the source reads as a fake pump.
  - **Step 3, confirmation:** a long red bar with `V > VMA` follows. The source treats this as a confirmed fakeout and expects a reversal down; on its chart, several red above-average bars then start a new downtrend.
- **Entry trigger:**
  - **(i) Filter use:** cancel or skip a CR-05(b) or CR-08 long if step 3 prints within N bars of the breakout.
  - **(ii) Fade use:** short at the close of the step-3 bar, **provided** that bar closes back below the broken resistance. Mirror for breakdowns.
- **Stop loss:** not stated. Above the post-breakout high plus the buffer.
- **Exit / target:** not stated. The pre-breakout range low or the nearest support zone if ≥ 1.5R, else 2R.
- **Trade management:** none stated
- **Our interpretation:**
  - The N-bar windows.
  - The "closes back below the level" requirement for the fade (added to keep it from firing on simple pullbacks).
  - Stops and targets.
- **Parameters to sweep:** `breakout_vol_mult: 1.5 [1.0–2.5]`, `weak_bars: 2 [1–4]`, `confirm_window: 5 [2–10]`, `require_close_back_below: on [on/off]`, `target_R: 2 [1.5–3]`, `tf: 1h [15m–4h]`
- **Data needed:** OHLCV. Reuses: zones, `structure-events.ts` (BOS gives the breakout), `volume.ts`, `liquidity.ts` (a fakeout is effectively a sweep of resting liquidity). Missing: a post-breakout volume sequence detector.
- **Source's claims:** says volume is the best way to judge a breakout. No statistics.

### CR-14 — BTC halving-cycle drawdown accumulation

- **Source:**
  - BTC Market Cycle, Halving, 5 Phases, and the BTC target for the 4th halving: book pp. 13–24 (PDF 10–15).
  - Bear/bull durations: p. 4 (PDF 5).
  - Launchpad timing: pp. 58–59 (PDF 32–33).
- **Style:** reversal (macro cycle)
- **Timeframes / markets in source:** BTC on weekly and daily (Bitstamp BTCUSD on TradingView), across years.
- **Testability:** C. The rules are fitted to 2–3 cycles, and the exit is a forecast, not a rule.
- **Context filter:**
  - A bear market after a cycle ATH. In the source's history, bears last ~1 year (408 and 365 days in cycles 1–2) and bulls ~3 years.
  - The author's timing: start buying about a year before the halving, hold until the following year's peak.
- **Setup:** the drawdown from the cycle ATH reaches 75–85%. The author derives this from an average 85% drawdown over the two previous cycles, giving $10,350–$17,250 below the $69k ATH.
- **Entry trigger:** accumulate (DCA) while the drawdown is inside the band. Our rule: buy equal tranches each week while `close ≤ ATH × 0.25`.
- **Stop loss:** none
- **Exit / target:**
  - Next ATH ≈ cycle bottom × (crypto-cap multiple × BTC-dominance ratio). The author's arithmetic is 14 × 0.73 ≈ 10, rounded to 8–10×, which gives $140–175k from a $17.5k bottom, expected in 2025.
  - Our rule: sell in tranches between 8× and 10× the cycle low, or at a calendar date ~18 months after the halving.
- **Trade management:** none stated
- **Our interpretation:**
  - Weekly DCA cadence.
  - Converting the target math into a sell band.
  - The calendar fallback.
- **Parameters to sweep:** `dd_entry: 0.75 [0.6–0.85]`, `exit_multiple: 8 [4–10]`, `exit_months_after_halving: 18 [12–24]`
- **Data needed:** daily BTC since 2011, halving dates, total crypto market cap (TOTAL) and BTC dominance (BTC.D) history. Reuses: none needed (ATH drawdown is trivial). Missing: a halving calendar and dominance / total-cap data feeds.
- **Source's claims:**
  - Average cycle drawdown of 85%; the next top at $140–175k; no losses if you follow the cycle.
  - **Post-publication check:** BTC bottomed near ~$15.5k in Nov 2022 (about −77%, inside the band). The cycle high so far is ≈ $126k (Oct 2025), short of the $140–175k forecast. The 4th halving fell on 20 Apr 2024; the book says May 2024 on p. 15 and March 2024 on p. 58.

### CR-15 — Binance Launchpad day-one buy and hold ("hidden gems")

- **Source:** Launchpad, Launchpad project, Hidden GEMS, book pp. 55–59 (PDF 31–33)
- **Style:** breakout (closest fit; it is really a new-listing buy-and-hold rule)
- **Timeframes / markets in source:** Binance spot, new Launchpad listings; holds of 1–3 years.
- **Testability:** B. It is mechanical, but needs a complete list of Launchpad listings, including coins that were later delisted.
- **Context filter:** cycle timing. Buy during the year before the halving (2023–2024) and hold until 2025.
- **Setup:** a coin newly listed on Binance spot through Launchpad.
- **Entry trigger:** if you missed the presale, buy on spot on listing day, after the first hour of trading. Our rule: market buy at the open of the 2nd hourly candle.
- **Stop loss:** none. The source says to ignore drops of days, weeks or months.
- **Exit / target:**
  - Hold at most 1–3 years.
  - When the position reaches 2–3×, withdraw the initial capital (and some profit) and recycle it into the next Launchpad coin.
  - Hold the remainder until 2025.
  - Our rule: at 2× sell 50%; time-exit the rest at a fixed date or after 36 months.
- **Trade management:** capital recycling into new listings, as above.
- **Our interpretation:**
  - The 2nd-hour entry.
  - The 50% at 2×.
  - The time exit.
- **Parameters to sweep:** `entry_delay_h: 1 [0–24]`, `take_initial_at: 2 [2–3]`, `max_hold_months: 36 [6–36]`
- **Data needed:** the list of Binance Launchpad projects with listing timestamps, 1H/1D OHLCV from listing onwards, and delisting dates. Reuses: none. Missing: an ingestion pipeline for listing events.
- **Source's claims:**
  - A table of 24 Launchpad coins (as of 16 Feb 2022) with an **average gain of 9858%** from launch price to ATH and 6918% to the then-current price.
  - Every coin is said to have gained ≥ 100% to its ATH (though #24 BETA is shown negative versus launch price).
  - Described as near-certain profit.
  - Not evidenced for a real trader: gains are measured to the ATH (hindsight), from the presale price rather than the first spot price, over one bull market, with survivorship bias.

### CR-16 — Order-book imbalance levels

- **Source:** "How to get an edge using the order book", book pp. 33–34 (PDF 20). Binance long/short ratio and taker buy/sell volume, p. 29 (PDF 18).
- **Style:** filter-only
- **Timeframes / markets in source:** BTC spot and futures order book (illustrative numbers).
- **Testability:** C. We have no historical L2 depth. It becomes B if we start recording depth snapshots.
- **Context filter:** none
- **Setup:** at a price level, resting bids far exceed asks; the source's example is 10,000 BTC bid vs 2,000 asked at $40k, i.e. 5:1. That is read as likely support and an upward push. Asks far exceeding bids is read as likely resistance or a pullback.
- **Entry trigger:** none (it is a level and bias filter).
- **Stop loss:** n/a
- **Exit / target:** n/a
- **Trade management:** n/a
- **Our interpretation:** imbalance = summed bid size ÷ summed ask size within ±0.5% of mid, flagged when ≥ 3 (or ≤ 1/3). The source's taker buy/sell ratio and long/short ratio can serve as crude flow filters.
- **Parameters to sweep:** `imbalance_min: 3 [2–6]`, `band_pct: 0.5 [0.1–1.0]`
- **Data needed:** L2 order-book snapshots; Binance futures long/short ratio and taker buy/sell volume (the public API keeps only ~30 days). Reuses: `liquidity.ts` conceptually. Missing: an order-book data feed.
- **Source's claims:** none quantified. The example is hypothetical.

### CR-17 — Dominance and sentiment regime filter

- **Source:**
  - Market dominance, book p. 8 (PDF 7).
  - Fear and Greed Index, pp. 37–38 (PDF 22).
  - Tip 6 "crypto dominance vs price", p. 104 (PDF 55), listed but not explained.
- **Style:** filter-only
- **Timeframes / markets in source:** TradingView BTC.D, ETH.D, USDT.D, TOTAL, OTHERS.D; the alternative.me Fear & Greed Index.
- **Testability:** C. Only a direction is implied; there are no thresholds and no rule for how to apply it. The author also says no single tool is 100% accurate.
- **Context filter:**
  - BTC dominance rising: money is rotating from alts into BTC.
  - Stablecoin (USDT) dominance rising: investors are selling into stablecoins (risk-off).
  - Fear & Greed below 50 = fear (hesitant buying); above 50 = greed (aggressive buying pushes price up).
- **Setup:** n/a
- **Entry trigger:** n/a. Used only as a gate.
- **Stop loss:** n/a
- **Exit / target:** n/a
- **Trade management:** n/a
- **Our interpretation:**
  - Block altcoin longs while `BTC.D(1D) > SMA20(BTC.D)`.
  - Block all longs while `USDT.D(1D) > SMA20(USDT.D)`.
  - Label FGI ≤ 25 / ≥ 75 as extreme regimes for reporting only.
- **Parameters to sweep:** `dom_ma: 20 [10–50]`, `use_btc_d: on [on/off]`, `use_usdt_d: on [on/off]`, `fgi_extreme: 25 [15–30]`
- **Data needed:** BTC.D / USDT.D / TOTAL daily series and FGI daily (available from Feb 2018). Reuses: none. Missing: external macro data ingestion.
- **Source's claims:** none quantified.

---

## Risk & money-management rules

| ID    | Source rule                                                                                                                                                                            | Codeable rule                                                                                                                                                                                                 | Source                                  |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --- | ------------------- |
| RM-01 | Risk 1–5% of capital per trade; risk comes first, profit second                                                                                                                        | `risk_pct ∈ [0.01, 0.05]`; **default 0.01 (our interpretation; the team uses 0.02)**. `qty = equity × risk_pct /                                                                                              | entry − stop                            | `   | book p. 89 (PDF 48) |
| RM-02 | Futures margin per trade = (margin balance × 80%) ÷ leverage (example: 100 × 0.8 ÷ 20 = 4 USDT)                                                                                        | `margin = 0.8 × equity / L`, so **notional = 0.8 × equity at any leverage**. Implied risk = `0.8 × stop_distance%`. Cap with RM-01: `notional = min(0.8 × equity, equity × risk_pct / stop_pct)`              | pp. 66–67 (PDF 36–37)                   |
| RM-03 | Other sizing examples: 5% of wallet as margin at 5×; split the wallet into 10 tranches of 10%                                                                                          | Optional mode `tranche_pct = 0.10`. Superseded by RM-01/02 in backtests                                                                                                                                       | pp. 66, 71 (PDF 36, 39)                 |
| RM-04 | Moderate leverage. Max leverage only when the stop is very tight (right at invalidation or a demand zone). High leverage is not recommended long-term. Margin trading allows up to 10× | `L ≤ L_max`, default 5× futures and 1× spot **(our interpretation)**. Assert `liquidation_price` is beyond `stop` with a margin of at least 1R, else reject the trade                                         | pp. 62, 69, 88 (PDF 34, 38, 47)         |
| RM-05 | A stop loss is mandatory and set before entry; never trade without one; never widen it                                                                                                 | Reject an order with no stop. Stop may only move toward profit                                                                                                                                                | pp. 71, 87 (PDF 39, 47)                 |
| RM-06 | Place the stop beyond key levels (support, demand, Fibonacci) with room; add allowance against stop hunters; trigger on Last, not Mark                                                 | `stop = level ∓ buffer`, `buffer = 0.25 × ATR` **(our interpretation)**. Trigger on the traded OHLC                                                                                                           | pp. 84, 87 (PDF 45, 47)                 |
| RM-07 | Split stop: 50% at the 1st support break, 50% at the 2nd (the 2nd is the true invalidation)                                                                                            | Two stop legs: `stop1` (50% of size) under support 1, `stop2` (50%) under support 2. Initial R measured to the size-weighted average stop                                                                     | p. 87 (PDF 47)                          |
| RM-08 | No more than 3 open futures positions; open a 3rd only after the others are partly taken profit or at break-even                                                                       | `open_positions ≤ 3`. Position #3 is allowed only if every open position has `stop ≥ entry` (long) or a partial TP done                                                                                       | p. 87 (PDF 47)                          |
| RM-09 | Scalping: at most 1–2 pairs at a time                                                                                                                                                  | `concurrent_scalp_symbols ≤ 2`                                                                                                                                                                                | p. 45 (PDF 26)                          |
| RM-10 | Move the stop to entry once price reaches 1:2. Conservative alternative: partial TP before the resistance retest                                                                       | `if unrealized ≥ 2R: stop = entry`. Optional `partial_tp_pct` at the next resistance                                                                                                                          | p. 88 (PDF 47)                          |
| RM-11 | After a partial TP, move the stop above entry; then add on each new resistance break ("rollover")                                                                                      | After partial TP: `stop = entry + ε`. Pyramiding allowed only when `stop ≥ entry`, adding at each new BOS. **Add size = 50% of the initial size (our interpretation)**                                        | p. 71 (PDF 39)                          |
| RM-12 | Targets are set before entry; take profit before resistance; R:R examples 1:3; the author's personal scalping ratio is 1:2                                                             | Target required at entry. `TP = next_opposite_zone − buffer`. `min_rr = 2` **(our interpretation)**, sweep 1.5–3                                                                                              | pp. 41, 44, 84, 88 (PDF 24, 25, 45, 47) |
| RM-13 | Holding-time envelopes per style                                                                                                                                                       | Time stops per the style table (12×5m, 24×1H, 180×4H)                                                                                                                                                         | pp. 44–47 (PDF 25–27)                   |
| RM-14 | Trade only 3–5 hours a day, then stop, however good the market looks                                                                                                                   | Per-day trading window: `max_session_hours = 4` **(our interpretation)** from the first entry. For a bot this mostly matters for alert fatigue; test whether it changes results                               | p. 86 (PDF 46)                          |
| RM-15 | Set daily, weekly and monthly loss quotas (and win quotas); stop when hit. No numbers given                                                                                            | Default from the team rules: 3 losses or −3R per UTC day; −6R per week; −10R per month → halt until the next period **(our interpretation)**. Win quota: **not implemented** (no number, and it caps winners) | p. 89 (PDF 48)                          |
| RM-16 | After a big loss, take a break, review, then restart small                                                                                                                             | After a breaker trips: next day `risk_pct × 0.5` for the first 3 trades **(our interpretation)**                                                                                                              | pp. 88–89 (PDF 47–48)                   |
| RM-17 | No revenge trading                                                                                                                                                                     | After a losing trade, no re-entry on the same symbol for `N = 3` bars **(team default)**                                                                                                                      | p. 88 (PDF 47)                          |
| RM-18 | Cross vs isolated: the author prefers cross for one-at-a-time trades and calls isolated safer                                                                                          | Backtests model **isolated** margin per position (one liquidation can't drain the others). Cross is not modelled                                                                                              | pp. 69–71 (PDF 38–39)                   |
| RM-19 | Start small (500–1,000 PHP); don't risk big capital while learning; paper-trade or backtest before using a strategy live                                                               | Paper-trading stage required before live. Live size ramps from a minimum notional                                                                                                                             | pp. 51, 73, 85, 93 (PDF 29, 40, 46, 50) |
| RM-20 | Frequent trading costs more in fees (scalping vs swing); max leverage multiplies fees                                                                                                  | Fee model is mandatory in every backtest (taker ≈ 0.05% futures and 0.1% spot per side, configurable), plus slippage of 1 tick or 0.02%                                                                       | pp. 41, 88 (PDF 24, 47)                 |

---

## Non-strategy content

These parts were read but contain nothing testable:

- **Crypto basics:** digital vs crypto currency, decentralisation, blockchain, how a transaction flows (sender → blockchain → validation → receiver), miners, white papers (pp. 1–3, 25–26).
- **Glossary:** ATH/ATL, arbitrage, long/short (the guitar-borrowing story), market-cap tiers (large ≥ $10B, mid $1–9.9B, low $100M–999M, micro < $100M), whales (≥ 1,000 BTC), DCA, fundamental analysis, volatility (pp. 2–12).
- **Economics primer:** supply/demand curves, the law of demand, max vs circulating supply, the bid/ask/spread table, maker vs taker (pp. 27–35).
- **Investing vs trading:** holding periods, who makes more money, a checklist before buying a first coin (DYOR, choose a reputable exchange, secure the account, diversify, only invest what you can lose) (pp. 39–43).
- **News trading:** defined as hunting announcements and listings ahead of time. No rules given (pp. 48–49).
- **Binance how-to:** registration and verification, buying USDT with GCash via P2P, wallet overview, deposit/withdraw/send, markets tab, Launchpool farming, Convert, margin, spot vs futures mechanics (1:1 spot PnL), USDⓈ-M vs COIN-M (with a liquidation-calculator walkthrough), order types (limit, market, stop-limit, OCO, post-only, stop-market, trailing stop, TWAP), TP/SL dialogs, hedge mode vs one-way mode, drawing tools, how to share PnL cards, how to change the referral code (pp. 50–84).
- **Psychology:** FOMO, fear and greed, how the Fear & Greed Index is composed, overconfidence, never giving up, treating trading as a business, journaling, share-your-knowledge (pp. 36–38, 85–94).
- **"How to start trading" 12 steps:** platform, mechanics, economics, mindset, candlesticks and chart patterns, S/R and trendlines, basic indicators (RSI, MACD, MA, EMA, volume), entry/exit points, price action and market structure (named only), real vs demo trading, journaling (pp. 90–94).
- **Candlestick anatomy:** colour, body and wick; one candle = one TF period; other chart types (line, bar, Heikin Ashi, Renko, Kagi, point-and-figure) are named only (pp. 95–97).
- **"Snipe a coin" tip list (p. 104):** seven tips — volume is king; candle open/close timing; first pullback entry; multiple TFs; check BTC; dominance vs price; law of demand. **Only the volume tip is explained** in this part.

---

## Red flags

1. **The team's method isn't in this part.** EMA 50/200, Stochastic, Heikin Ashi rules, the session filter, 2% risk and the 3-losses-a-day rule are all missing. The structure, execution, cheat-sheet and risk chapters (book pp. 141–355) are not in the scan. Treat TEAM-01 as still unsourced, and get Part 2+ before finalising it.
2. **Unevidenced or hindsight performance claims:**
   - Launchpad coins: an average 9858% gain, every coin up 100%+ to its ATH, near-certain profit. These are measured from presale price to each coin's ATH, over one bull run, from a self-selected list.
   - "The first pullback entry has above 70% success rate" (p. 104). It is never defined in this part.
   - CME gaps get filled about 95% of the time (p. 6).
   - 80–85% of traders fail and 5% are profitable (p. 89); trading is 90% mindset and 10% skill (p. 91).
   - None of these is sourced. Worth testing as statistics before using any of them as a rule: the 70% first-pullback claim (once it's defined), the 95% CME gap fill, and the claim that the candle after a marubozu is usually the same colour.
3. **Single hand-picked screenshots stand in for evidence:**
   - MACD 5/35/5 vs 12/26/9 on one TRB 15m chart.
   - EMA + RSI(2) on one TRB 5m chart, where the author says the rule would have been profitable.
   - Buy/sell marks drawn after the fact on an XMR 5m chart.
   - The volume reversal and pullback examples are all chosen after the outcome is known.
4. **Curve-fit cycle maths:**
   - An average 85% drawdown from two observations.
   - A target built by multiplying two ratios (cap multiple × dominance ratio) chosen to fit history.
   - Inconsistent halving dates (May 2024 on p. 15, March 2024 on p. 58; actual 20 Apr 2024).
   - The forecast top of $140–175k did not happen by the time of writing (cycle high ≈ $126k).
   - Language about the safest date to buy and no losses.
5. **Dangerous leverage messaging for beginners:**
   - Promotes 20× PnL share cards (+134%, −197%).
   - Prefers cross margin, where one bad trade can liquidate the whole futures wallet.
   - Endorses max leverage whenever the stop is tight.
   - Allows up to 5% risk per trade.
   - The 80%-of-balance notional formula (RM-02) is reasonable only if stops are tight. With a 10% stop it means 8% of equity at risk per trade.
6. **Conflict of interest:** the book promotes the author's Binance referral code (a commission on users' fees) and shows PnL cards stamped with it, while recommending Binance throughout.
7. **Factual and copy errors that could flip a bot's logic:**
   - It says high volume means a **wider** spread and low volume a narrower one (p. 32); the opposite is true.
   - The shooting-star notes say to go long, and to complete the entry on a green candle (p. 102). Read literally, these are long instructions on a bearish pattern.
   - Doji is listed in the contents but never explained.
   - Implement from the mirror logic, not the literal text.
8. **Too much freedom in "confluence":** almost every setup says to add MA, volume and RSI as confluence, but never says how many must agree or with what settings. Each choice we pin down adds degrees of freedom, so overfitting is the main risk. Keep sweeps narrow and hold out data, and pre-register the defaults above before looking at results.
9. **"Confused volume" reads both ways:** the same small-body volume spike is bullish after a downtrend (p. 107), but in an uptrend it can mean either continuation or reversal depending on the _next_ bar (pp. 110–111). That is inherently prone to hindsight. Both branches have to be tested together (CR-11 and CR-12) and judged on net expectancy.
10. **Venue and instrument mismatch:**
    - Volume rules are tuned on Binance futures volume. The author himself says volume is exchange-specific.
    - Shorts (CR-02, CR-04 bearish, CR-11b, CR-13 fade) can't be executed on MEXC spot. They can only be backtested as signals until futures are supported.
