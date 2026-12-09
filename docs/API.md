# API Reference

Base URL: `http://localhost:4000/api` (override with `VITE_API_URL` on web).

## Health

```
GET /health
→ { status: "ok", timestamp: ISO8601 }
```

## Markets

### List (paginated scanner)

```
GET /markets/list
```

| Query | Type | Default |
|-------|------|---------|
| `page` | number | 1 |
| `limit` | number | 25 (max 100) |
| `search` | string | — |
| `filter` | `all` \| `gainers` \| `losers` | `all` |
| `confidence` | `all` \| `high` \| `medium` \| `low` | `all` |
| `sort` | `volume` \| `confidence` \| `change` \| `name` | `volume` |
| `setup` | comma-separated setup keys | — |
| `setupMode` | `or` \| `and` | `or` |

Response:

```json
{
  "markets": [{
    "symbol": "BTCUSDT",
    "baseAsset": "BTC",
    "lastPrice": 67000,
    "priceChangePercent": 1.2,
    "quoteVolume": 1000000000,
    "confidence": 82,
    "confidenceLevel": "high",
    "trend": "bullish",
    "setups": [{ "type": "near_1d_support", "label": "Near 1D S" }]
  }],
  "meta": { "page": 1, "limit": 25, "total": 433, "totalPages": 18, "updatedAt": "..." }
}
```

### Export CSV

```
GET /markets/list/export
```

Same query params as list. Returns `text/csv` attachment.

### Structure (detail page)

```
GET /markets/:symbol/structure?interval=1h&limit=500
```

Intervals: `1m`, `5m`, `15m`, `1h`, `4h`, `1d`.

Returns: `structure`, `fvgs`, `confidenceBreakdown`, `structureEvents`, `liquidityLevels`, `orderBlocks`, `candles`, `ticker`.

### Candles / Ticker

```
GET /markets/:symbol/candles?interval=1h&limit=200
GET /markets/:symbol/ticker
```

## Auth (requires MongoDB)

```
POST /auth/register   { email, password }
POST /auth/login      { email, password }
GET  /auth/me         Authorization: Bearer <token>
```

## Watchlist

```
GET    /watchlist
POST   /watchlist/:symbol
DELETE /watchlist/:symbol
```

Requires auth header.

## Preferences

```
GET   /preferences
PATCH /preferences
```

Requires auth header. Fields:

| Field | Type | Default |
|-------|------|---------|
| `defaultChartInterval` | `1m`…`1d` | `1h` |
| `showFvgs` | boolean | `false` |
| `unmitigatedOnly` | boolean | `true` |
| `showSr` | boolean | `true` |
| `showHtfFvgs` | boolean | `false` |
| `useTouchSpan` | boolean | `false` |
| `pageLimit` | 25 \| 50 \| 100 | `25` |
| `defaultLadderEntries` | 2 \| 3 \| 4 \| 5 | `3` |
| `defaultRiskBudget` | number | `5` |
| `defaultLeverage` | number | `200` |
| `showOrderBlocks` | boolean | `false` |
| `fvgMitigationMode` | `wick` \| `ce50` | `wick` |

## Paper trades (requires MongoDB when logged in)

```
GET    /paper-trades
POST   /paper-trades          body: plan without id
GET    /paper-trades/:id
PATCH  /paper-trades/:id      { cancel: true } or status/entries update
```

Logged-out clients persist plans in `localStorage` (`alertrade.paper-trades`).

## Backtests and paper bots (read-only)

```
GET /backtests                        run summaries, newest first
GET /backtests/:strategyId/:runId     RunResult + report.md (equity downsampled above 3000 points)
GET /bots                             PAPER bots with status (pid liveness checked)
GET /bots/:id                         config, status, closed trades (newest 500)
GET /bots/:id/events?limit=100        recent events, newest first (default 100, capped at 1000)
```

Read-only views of the files written by `pnpm backtest run` / `pnpm backtest validate` (`$ALERTRADE_RESULTS_DIR`, default `<repo>/results`) and `pnpm backtest bot` (`$ALERTRADE_DATA_DIR/paper`, default `<repo>/data/paper`). Missing dirs return empty lists. Path params must match `[A-Za-z0-9._-]` with no `..` (400 otherwise). Each run carries the strategy's latest validation verdict (`validation`, or `null` = not validated). There are no endpoints that run backtests, start/stop/reset bots or write files. Paper bots are simulated: no real orders.

## Commodity symbols

MEXC spot has no native XAG/USDT. Search **xag** resolves to **KAGUSDT** (silver proxy). Gold proxy: **XAUTUSDT**. MEXC futures `SILVER_USDT` is not supported.

## WebSocket — live klines

```
WS /api/ws/market
```

**Subscribe**

```json
{ "action": "subscribe", "symbol": "BTCUSDT", "interval": "1h" }
```

**Kline update**

```json
{
  "type": "kline",
  "symbol": "BTCUSDT",
  "interval": "1h",
  "candle": { "openTime": 1700000000000, "open": 42000, "high": 42100, "low": 41900, "close": 42050, "volume": 12.5 }
}
```

Intervals: `1m`, `5m`, `15m`, `1h`, `4h`, `1d`. Server decodes MEXC protobuf and relays JSON.

## Errors

| Code | Meaning |
|------|---------|
| 400 | Invalid symbol |
| 401 | Unauthorized |
| 502 | MEXC upstream failure |
| 503 | MongoDB not configured |
