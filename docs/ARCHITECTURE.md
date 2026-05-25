# Architecture

## Monorepo layout

```
alertrade/
├── apps/server/     Fastify API, MEXC proxy, Mongo auth
├── apps/web/        Vite + React dashboard & detail
├── packages/core/   Pure analysis (zones, FVG, setups)
├── packages/config/ Zod env parsing
└── docs/            This documentation
```

## Server layout

```
apps/server/src/
├── exchanges/mexc/client.ts   REST client (klines, ticker, symbols)
├── services/market/
│   ├── list.ts                Scanner pagination + CSV
│   ├── scoring.ts             MTF confidence scoring
│   └── structure.ts           Detail page analysis
├── market-routes.ts           HTTP routes
└── auth.ts                    Mongo auth
```

## Data flow

```text
MEXC public API (api.mexc.com)
        │
        ▼
exchanges/mexc/client.ts
  · exchangeInfo cache (5 min)
  · kline cache (60 s)
        │
        ▼
services/market/scoring.ts
  · score cache (5 min per symbol)
        │
        ▼
packages/core
  · analyzeMtfStructure (1D + 4H + 1H)
  · analyzeFvgs + analyzeHtfFvgs
  · detectSetups, computeConfidenceBreakdown
  · detectStructureEvents, findLiquidityLevels, findOrderBlocks
        │
        ▼
apps/web
  · Dashboard: setup scanner + pagination + watchlist filter
  · MarketDetail: chart + structure panels + prefs-driven toggles
  · LadderSimulator: sizing + paper plan save
  · Trades: live fill tracking via WS
```

## Frontend stores (Zustand)

| Store | Key | Purpose |
|-------|-----|---------|
| `auth.store` | `alertrade.auth` | JWT + user session |
| `watchlist.store` | `alertrade.watchlist` | Starred symbols; API when logged in |
| `preferences.store` | `alertrade.prefs` | Chart/scanner/ladder defaults |
| `paper-trades.store` | `alertrade.paper-trades` | Paper plans + live evaluation |

On login, watchlist and preferences merge local → MongoDB then clear local keys.

## Paper trade flow

```text
LadderSimulator (valid parsed ladder)
        │
        ▼
createPaperTradeFromLadder (@alertrade/core)
        │
        ├── logged in → POST /api/paper-trades (MongoDB)
        └── logged out → localStorage
        │
        ▼
/trades/:id  →  usePaperTrade hook
        │
        ▼
useMexcKline (WS)  →  evaluatePaperTrade on each tick
        │
        ▼
PATCH /paper-trades/:id  or localStorage update
```

Fill logic: long entries fill when price ≤ level; short when price ≥ level. SL/TP detected mode-aware.

## Scoring pipeline (list)

1. Fetch all USDT tickers from MEXC
2. Apply search / gainers / losers filter
3. If sort=confidence, confidence filter, or setup filter → score top 250 by volume
4. Else score only current page (25 default)
5. Per symbol: 3 kline fetches (1D, 4H, 1H) + FVG on 1H for setup tags

## Live market data (WebSocket)

MEXC spot klines use **protobuf** on `wss://wbs-api.mexc.com/ws`. The browser never talks to MEXC directly — one server engine decodes and fans out JSON.

```text
MEXC WS (protobuf)
        │
        ▼
exchanges/mexc/ws/engine.ts     single connection, ≤30 subs, ping/reconnect
        │
        ▼
ws/market-gateway.ts            /api/ws/market → JSON to clients
        │
        ▼
apps/web useMexcKline()         subscribe { action, symbol, interval }
```

Client protocol:

```json
→ { "action": "subscribe", "symbol": "BTCUSDT", "interval": "1h" }
← { "type": "kline", "symbol": "BTCUSDT", "interval": "1h", "candle": { ... } }
```

Interval mapping lives in `packages/core/mexc-ws.ts` (`1h` → `Min60`, etc.).

## Chart rendering

- **lightweight-charts** v5 candlesticks
- Custom `ZoneBandsPrimitive` for S/R + FVG + order block rectangles
- Optional touch-span width from zone `firstTouchTime` → `lastTouchTime`

## Persistence (optional)

MongoDB collections when `MONGODB_URI` is set:

| Collection | Purpose |
|------------|---------|
| `users` | Email + scrypt password hash |
| `watchlists` | `{ userId, symbols[] }` |
| `preferences` | `{ userId, prefs }` |
| `paper_trades` | Paper trade plans per user |

Auth uses HS256 JWT signed with `JWT_SECRET`.

## Testing

```bash
pnpm typecheck   # all packages
pnpm test        # core + server + web unit
pnpm test:e2e    # Playwright dashboard → detail
```

## Environment

| Variable | Package | Purpose |
|----------|---------|---------|
| `MONGODB_URI` | server | Auth, watchlist, prefs |
| `JWT_SECRET` | server | Token signing (min 16 chars) |
| `FRONTEND_URL` | server | CORS origin |
| `VITE_API_URL` | web | API base URL |

## WebSocket

| Route | Description |
| ----- | ----------- |
| `WS /api/ws/market` | Live MEXC kline relay (JSON) |

Subscribe: `{ "action": "subscribe", "symbol": "BTCUSDT", "interval": "1h" }`  
Unsubscribe: `{ "action": "unsubscribe", ... }`  
Updates: `{ "type": "kline", "candle": { openTime, open, high, low, close, volume } }`
