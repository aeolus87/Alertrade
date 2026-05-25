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

Capped 0–100. Levels: **high** ≥70, **medium** ≥45, **low** &lt;45.

## Structure events

**BOS** (break of structure) and **CHoCH** (change of character) derived from last two swing highs/lows vs current trend on 1D, 4H, and 1H.

## Liquidity

Equal highs/lows: swing clusters within **0.15%**. Marked **swept** if price trades through after formation.

## Order blocks

Last opposing candle before a displacement move (body ≥1.5× average). Mitigated on wick touch.
