# Alertrade — Product Plan

> Structure scanner for MEXC USDT spot. Not financial advice.

**Alerts excluded from scope** — no push notifications, Telegram, or alert delivery.

---

## Implemented ✅

### P0 — Setup Scanner
- Setup filters: near 1D S/R, open FVG, bull+bear combos, confluence
- API `setup=` + `setupMode=and|or`
- Dashboard setup chips, row badges, OR/AND toggle
- **Dashboard table** — fixed column layout (`table-fixed` + `colgroup`) for header/body alignment
- Saved scanner presets (localStorage)
- CSV export

### P1 — Structure quality
- **Confidence breakdown** disclosure on detail page (factor list with +/- points)
- **Trade thesis panel** — bias, setup tags, top alerts (“what matters now”)
- **Structure alerts list** on detail (server alerts rendered in UI)
- FVG displacement filter (1.2× avg body)
- FVG trend alignment on scanner
- FVG ↔ S/R confluence score
- BOS / CHoCH labels (1D, 4H, 1H)
- Equal highs/lows liquidity + sweep detection
- Order block detection (basic)

### P2 — Scanner depth & MTF
- **4H** mid zones in MTF structure
- HTF FVG overlay (1H/4H on chart)
- Multi-setup AND/OR filters
- Saved scanner presets
- Export scan results (CSV)

### P3 — Platform
- Auth register/login (MongoDB + JWT)
- Watchlist CRUD (MongoDB) + **Watchlist UI** (star, filter, localStorage fallback)
- User preferences API + **Settings page** (`/settings`)
- Login page at `/login`

### P4 — Chart polish
- Zone touch-span rectangles
- Chart toggles: S/R, FVG, HTF FVG, touch span, **order blocks on chart**
- **FVG 50% CE mitigation mode** (Wick vs CE toggle)
- Session killzone hint (UTC labels)
- Docs: STRUCTURE, FVG, API, SETUP-SCANNER, ARCHITECTURE

### P5 — Ladder & live
- **Ladder simulator** + Trade This bridge from detail
- Ladder price table uses shared `formatPrice` decimals (sub-$1 pairs show 4–6 dp)
- **Live MEXC WS klines** via `/api/ws/market`
- Zone-aware ladder prefill + alternate setup card
- Commodity search aliases (KAG/silver, XAUT/gold)

### P6 — Paper trading Phase 1
- Save ladder plan → track fills vs live price
- `/trades` list + `/trades/:id` detail
- MongoDB persistence when logged in; localStorage when not

### Existing (prior)
- Paginated USDT pair list, search, sort, confidence filter
- MTF S/R zones, confidence score, crypto logos
- lightweight-charts with zone bands
- FVG detection, mitigation, curation, toggles
- Chart intervals 1M–1D

---

## Not implemented ❌

| Item | Notes |
|------|-------|
| Multi-exchange (Bybit, OKX) | MEXC spot only |
| Futures / perps | Spot only; XAG → use KAGUSDT |
| Backtesting / replay | — |
| Push / Telegram alerts | Out of scope |
| Real order execution | Paper plans only |

---

## Docs

| File | Topic |
|------|-------|
| [STRUCTURE.md](./STRUCTURE.md) | Zones, trends, confidence |
| [FVG.md](./FVG.md) | Gap rules & curation |
| [SETUP-SCANNER.md](./SETUP-SCANNER.md) | Filter definitions |
| [API.md](./API.md) | Route reference |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Monorepo & pipeline |

---

*Last updated: product loop sprint (Phases 1–6).*
