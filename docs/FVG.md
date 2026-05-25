# Fair Value Gaps (FVG)

## Definition

3-candle imbalance on the selected chart timeframe:

- **Bullish FVG**: `candle[i-1].high < candle[i+1].low`
- **Bearish FVG**: `candle[i-1].low > candle[i+1].high`

Gap bounds = the unfilled space between those wicks.

## Filters

| Filter | Default | Purpose |
|--------|---------|---------|
| Min gap size | 0.08% of mid | Ignore noise |
| Displacement | middle body ≥ 1.2× avg | Require impulse candle |
| Trend alignment | on for scanner | FVG direction matches 1D or 1H trend |
| Overlap dedupe | on | Keep largest overlapping gap per direction |

## Mitigation

**Wick touch** after formation (any later candle overlaps gap range) = **mitigated**.

No 50% CE (consequent encroachment) mode in v1.

## Actionable gaps

A gap is actionable when unmitigated (or mitigated but still near price) and:

- Price **inside** the gap, or
- Bullish gap **below** price (potential retrace support), or
- Bearish gap **above** price (potential bounce resistance)

## Display curation

- Max **3** on chart + detail panel
- Picks nearest bull + bear + inside gaps
- Dashboard scanner uses **1H FVGs** for setup tags

## HTF overlay

On detail page, optional **1H/4H FVG** bands overlay regardless of chart interval.

## S/R confluence

When a gap overlaps a major/mid/minor zone, `confluenceScore` boosts (10–30 by zone TF).

## API

Structure response includes:

```json
{
  "fvgs": {
    "all": [],
    "nearbyUnmitigated": [],
    "actionable": [],
    "htf": { "1h": [], "4h": [] }
  }
}
```
