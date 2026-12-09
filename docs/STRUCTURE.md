# Market Structure

How Alertrade calculates zones, trends, and confidence.

## Timeframes

| Layer | Timeframe | Role |
|-------|-----------|------|
| Major | 1D | Primary support/resistance zones |
| Mid | 4H | Intermediate zones + confluence with 1D |
| Minor | 1H | Near-term zones + confluence with 1D/4H |

## Swing detection

5-bar pivot lookback on each timeframe:

- **Swing high**: high greater than `lookback` bars on each side
- **Swing low**: low lower than `lookback` bars on each side

## Zone clustering

Swings within **0.3%** of each other merge into one zone:

- `low` / `high` = min/max of cluster prices
- **Touch count** = swings in cluster + wick re-entries after formation
- **Strength** (0–100) from touches, age, MTF overlap, proximity, trend alignment

## MTF confluence

When a lower-TF zone overlaps a higher-TF zone (≤0.5% gap or price overlap), strength gets **+25**.

## Trend

Last two swing highs and lows compared:

- Higher highs + higher lows → **bullish**
- Lower highs + lower lows → **bearish**
- Otherwise → **ranging**

## Confidence score

Base 35, then:

| Factor | Points |
|--------|--------|
| Clear 1D trend | +15 |
| 4H aligned with 1D | +8 |
| 1H aligned with 1D | +10 |
| Multiple zones | +10 |
| Best zone strength × 0.2 | up to +20 |
| Price near key level | +12 |
| Caution flags | −20 |
| 1D ranging | −8 |

### Indicator-driven signal factors

Confidence also folds in technical signals derived from candles (incl. volume):

| Signal factor | Points |
|---------------|--------|
| Climax volume (rel-vol ≥ 2×) | +10 |
| High relative volume (≥ 1.5×) | +6 |
| Dead volume (≤ 0.6×) | −8 |
| Bullish / bearish RSI divergence | +6 |
| Falling knife — reversal confirmed | −5 |
| Falling knife — no confirmation | −15 |
| Severe falling knife — no confirmation | −25 |
| Elevated news risk (high-impact event ≤ 12h) | −8 |
| High news risk (high-impact event ≤ 2h) | −15 |

Capped 0–100. Levels: **high** ≥70, **medium** ≥45, **low** &lt;45.

## Technical indicators

- **ATR** — Wilder's Average True Range (14). Used to size moves and stops in ATR multiples (`atrMultiple`).
- **RSI** — Wilder's RSI (14). Surfaced only via divergence, never as overbought/oversold spam.
- **Relative volume** — last bar volume vs trailing 20-bar average. Climax ≥2×, high ≥1.5×, dead ≤0.6×. Feeds zone strength (near-price 1H zones) and entry scoring.

## Falling-knife detector

A "knife" is a strong, extended down-move with an expanding range, detected over the last 5 bars:

- climax bar range ≥ **1.8 × ATR**, and
- ≥ **3** consecutive down closes into it.

It reports **severity** (mild / severe — severe when range ≥2.5× ATR, ≥5 down closes, or ≥1 ATR below the nearest support) and whether a **reversal confirmation** has printed after the climax (bullish engulfing, first higher-low, or sweep-and-reclaim of support). Surfaced as a `Falling Knife` caution tag + alert.

## RSI divergence

- **Bullish**: price prints a lower low while RSI prints a higher low.
- **Bearish**: price prints a higher high while RSI prints a lower high.

Compared at the last two confirmed price pivots. Surfaced as `Bull Divergence` / `Bear Divergence` confirmation tags.

## Entry score & veto multipliers

Entry score starts from additive setup points + confidence weighting + positive confirmations
(volume confirmation, trend-aligned divergence), then is scaled **down** by veto multipliers:

| Veto | Multiplier |
|------|-----------|
| Counter-trend vs 1D | ×0.6 |
| Counter-trend vs 4H | ×0.75 |
| Unconfirmed falling knife (mild) | ×0.6 |
| Unconfirmed falling knife (severe) | ×0.35 |
| Dead volume | ×0.8 |
| Elevated news risk | ×0.85 |
| High news risk | ×0.6 |

This ensures a strong structure setup running into an unconfirmed knife scores low.

## News / economic-calendar guard

Server-side guard (cached ~30 min, graceful degradation):

- **Primary (keyless):** ForexFactory weekly JSON (`nfs.faireconomy.media`), filtered to high-impact events.
- **Fallback (optional key):** Financial Modeling Prep `economic_calendar`, enabled only when `FMP_API_KEY` is set.

Risk level: **high** when a high-impact event is ≤2h away, **elevated** when ≤12h, otherwise **none**. If no source is reachable the guard reports unavailable and applies no penalty (feature simply goes dark).

## Structure events

**BOS** (break of structure) and **CHoCH** (change of character) derived from last two swing highs/lows vs current trend on 1D, 4H, and 1H.

## Liquidity

Equal highs/lows: swing clusters within **0.15%**. Marked **swept** if price trades through after formation.

## Order blocks

Last opposing candle before a displacement move (body ≥1.5× average). Mitigated on wick touch.
