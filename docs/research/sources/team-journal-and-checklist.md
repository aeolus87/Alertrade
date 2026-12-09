# Team journal & trading checklist — converted

Sources:

- `MW3 KALMADO PROJECT.xlsx` (trading journal template, dated 23 Feb 2026)
- Trading checklist posted to the team channel (`@everyone 📝 Trading Checklist`)

Both are the team's own material, so they're converted in full here, then turned into rules a bot can enforce.

---

## 1. The journal (`MW3 KALMADO PROJECT.xlsx`)

### What's in the file

Six sheets — `COIN 1`, `COIN 2`, `COIN 3`, `COIN 4`, `Sheet 1`, `Sheet 2` — all the **same template**, one per coin. **Every sheet is empty**: no trades logged yet, capital is 0, so every stat cell shows `#DIV/0!`.

**Header block**

| Cell    | Label              | Value / formula                                                                          |
| ------- | ------------------ | ---------------------------------------------------------------------------------------- |
| A1      | Trading journal    | 02/23/2026                                                                               |
| C1      | 0.5% margin rule   | —                                                                                        |
| D1 / F1 | Target 10% monthly | `F1 = C2 × 10%` (monthly target in currency)                                             |
| G1 / G2 | Starting margin    | `0.005` (0.5%)                                                                           |
| H1      | Duration           | —                                                                                        |
| I1      | Edge               | **Market structure / EMA / Stoch / Heikin Ashi** — "risk management / edge / discipline" |
| A2 / C2 | Capital            | starting balance                                                                         |
| D2      | Total profit       | `SUM(D4:D103)`                                                                           |
| E2      | Total loss         | `SUM(E4:E103)`                                                                           |
| F2      | Net                | `D2 − E2`                                                                                |

**Trade rows (rows 4–103, 100 trades per sheet)**

| Column | Meaning                          | Formula                                           |
| ------ | -------------------------------- | ------------------------------------------------- |
| A      | Date / time                      | manual                                            |
| B      | Asset / trend / entry price (EP) | manual, all in one cell                           |
| C      | Trades                           | manual                                            |
| D      | Profit                           | manual                                            |
| E      | Loss                             | manual                                            |
| F      | Balance                          | `previous balance + D − E` (row 4 starts from C2) |
| G      | Next margin                      | `F × 0.5%` (position size for the next trade)     |
| I      | Note (emotion)                   | manual                                            |

**Stats block (column K–L, inputs in M–N)**

| Stat           | Formula                                  | Inputs                               |
| -------------- | ---------------------------------------- | ------------------------------------ |
| Win rate       | `M2 / N2`                                | # wins / # trades (typed in by hand) |
| Average gain   | `M4 / N4`                                | total of winning trades / # wins     |
| Lose rate      | `M6 / N6`                                | # losses / # trades                  |
| Average loss   | `M8 / N8`                                | total of losing trades / # losses    |
| **Expectancy** | `WinRate × AvgGain − LoseRate × AvgLoss` | —                                    |

**Rules (row 105):** 2% risk per trade · max 3 losses per day · no revenge trading.

### Issues found

1. **"0.5% margin" and "2% risk" are two different things, and they conflict.** Column G sizes the next trade as 0.5% of balance (margin/collateral). The rule in row 105 says risk 2% per trade. Risk is _stop distance × position size_; margin is just the collateral. With leverage, 0.5% margin can mean anything from 0.05% to 10%+ risk. **Decision needed:** we recommend sizing by risk — `size = (balance × risk%) / |entry − stop|` — and dropping the margin rule.
2. **Stats aren't calculated from the trades.** The win/loss counts in M–N are typed by hand, so they drift from the rows. The bot's journal will compute them from the trade list.
3. **Missing columns** that matter more than raw profit: stop price, **R-multiple** (profit ÷ initial risk), setup name, checklist passed (yes/no), screenshot/link, exit reason. Without R-multiples you can't compare trades of different sizes, and without a setup tag you can't tell which setup works.
4. **"Target 10% monthly"** compounds to ~214%/year. As a goal it pushes overtrading; the bot should report it, never chase it.
5. **One sheet per coin** splits the sample. Edges need hundreds of trades to measure; one journal with an `asset` column is better.

---

## 2. The checklist

### 1️⃣ Trading routine

- **Timeframe:** is the trade formed on my chosen timeframe?
- **Session:** is it during my active session (e.g. US / UK)?
- **Market / pair:** is it one of my selected markets or pairs?

### 2️⃣ Trading strategy

- **Setup rules:** does it meet my setup rules? (e.g. 50 EMA above 200 EMA for a long)
- **Entry validity:** is there a valid entry? (e.g. candlestick pattern confirmation)

### 3️⃣ Money management

- **Risk amount:** am I risking the right % of my account?
- **Stop loss:** is my stop set correctly?
- **Profit target:** is my target set according to plan?
- **Risk:reward:** does the trade meet the minimum R:R?

---

## 3. As bot rules

The checklist is already the outline of a bot: each question is a gate a signal must pass. In order:

| #   | Gate                  | Codeable rule (default — tune per strategy)                                                                        |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------ | --------------------------------- |
| G1  | Universe              | `symbol ∈ watchlist` (and min 24h volume, e.g. ≥ $5M, to avoid illiquid coins)                                     |
| G2  | Timeframe             | signal computed on the strategy's declared timeframe only                                                          |
| G3  | Session               | `UTC hour ∈ [07:00, 21:00)` (London open → NY close). Crypto trades 24/7, so this one gets **tested, not assumed** |
| G4  | Regime / setup        | e.g. `EMA50 > EMA200` for longs, `<` for shorts                                                                    |
| G5  | Entry trigger         | candlestick confirmation on a closed bar (pattern definitions in `candlestick-bible.md`)                           |
| G6  | Stop                  | stop must exist before entry; structural (beyond last swing) or ATR-based                                          |
| G7  | Target                | defined before entry; structural (next level) or fixed R                                                           |
| G8  | Min R:R               | `(target − entry) / (entry − stop) ≥ 2.0` (sweep 1.5–3)                                                            |
| G9  | Sizing                | `size = balance × 2% /                                                                                             | entry − stop | ` (decision pending: see issue 1) |
| G10 | Daily circuit breaker | after **3 losing trades** in a UTC day → no new entries until next day                                             |
| G11 | No revenge            | after a loss, no new entry on the same symbol for N bars (default 3)                                               |

Every signal logs which gates it passed or failed, so we can later ask questions like "what if we dropped the session filter?"

---

## 4. The team's own strategy — TEAM-01 (provisional)

The journal names the edge (**market structure + EMA + Stochastic + Heikin Ashi**) and the checklist gives the regime rule (50/200 EMA). Together:

### TEAM-01 — Structure + EMA trend, Stochastic pullback, Heikin Ashi trigger

- **Style:** trend-continuation (buy pullbacks in an uptrend, sell rallies in a downtrend)
- **Testability:** B — the ingredients are named, but the exact settings below are **our interpretation** until the team confirms them
- **Context filter:** `EMA50 > EMA200` **and** market structure bullish (last swing high and low both higher than the previous ones). Mirror for shorts.
- **Setup:** pullback = `Stoch %K(14,3,3)` drops below 20 while the trend filter holds
- **Entry trigger:** on the first closed bar where `%K` crosses back above `%D` **and** the Heikin Ashi candle turns bullish (HA close > HA open, ideally no lower wick) → buy at next bar open
- **Stop loss:** below the most recent swing low (fallback `1.5 × ATR(14)` below entry)
- **Exit / target:** fixed `2R`, or the previous swing high if that's further; alternative exit = first bearish HA candle after reaching `1R`
- **Parameters to sweep:** EMA fast `50 [20–100]`, EMA slow `200 [100–300]`, stoch oversold `20 [10–30]`, target `2R [1.5–3]`, timeframe `1H [15m, 1H, 4H]`
- **Data needed:** OHLCV. Reuses: swings/structure (`market.ts`), ATR. Missing: EMA, Stochastic, Heikin Ashi
- **Spot caveat:** on MEXC **spot**, shorts can't be executed; short signals get backtested as signals, not run live, unless we add futures

> **Checked against `crypto-part1.md`: the course doesn't define this method.** The scanned PDF covers only book pages 1–112 of 355. EMA 50/200, Stochastic, Heikin Ashi, session filters, 2% risk and the 3-losses rule all appear nowhere in it. They're probably in the missing chapters (Trading Execution, Cheat Sheet, Risk Management, Market Structure — book pp. 141–355). Until the team supplies those pages, or confirms the settings above, TEAM-01 stays **our interpretation**.
