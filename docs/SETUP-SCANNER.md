# Setup Scanner

Filter ~400 USDT pairs by market-structure setups.

## Setup types

| Key | Label | Rule |
|-----|-------|------|
| `near_1d_support` | Near 1D S | Price within 1.5% of major 1D support (or inside zone) |
| `near_1d_resistance` | Near 1D R | Price within 1.5% of major 1D resistance |
| `open_fvg` | Open FVG | Unmitigated actionable 1H FVG near price |
| `bull_near_support` | Bull + S | 1D bullish + near major 1D support |
| `bear_near_resistance` | Bear + R | 1D bearish + near major 1D resistance |
| `confluence` | Confluence | 1H/4H zone overlaps 1D zone + price near overlap |
| `demand_sniper` | Demand Sniper | Tight (0.75%) at demand: 1D major support, MTF support stack, or bull trend + bullish FVG at support — excludes 1D bearish |

## API

```
GET /api/markets/list?setup=near_1d_support,open_fvg&setupMode=and
```

| Param | Values | Default |
|-------|--------|---------|
| `setup` | Comma-separated setup keys | (none) |
| `setupMode` | `or` \| `and` | `or` |

When any setup filter is active, the server scores top **250** pairs by volume (same as confidence sort).

## Dashboard

- Setup chips toggle filters
- **OR** = match any selected setup
- **AND** = match all selected setups
- Badges on each row show active setups for that symbol
- **Save preset** stores filter combo in localStorage
- **Export CSV** downloads current filtered page (max 100 rows)

## Examples

**Pullback longs (OR):**

```
setup=bull_near_support,confluence
```

**Sniper longs at demand (OR):**

```
setup=demand_sniper
```

**High-confluence only (AND):**

```
setup=near_1d_support,open_fvg,confluence&setupMode=and
```
