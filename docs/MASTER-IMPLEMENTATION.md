# Alertrade — Master Implementation Prompt

> **Copy everything below the line into a new Agent session.**  
> Goal: ship the full product loop in one continuous execution — not a demo, not stubs, not “we’ll wire it later.”

---

## AGENT DIRECTIVE — READ FIRST

You are implementing **Alertrade Phase 5: Complete Product Loop**. You do **not** stop until every acceptance criterion in this document passes. You do **not** ask the user to “test manually” for things you can verify yourself. You do **not** leave TODOs, placeholder UI, or API routes without frontend wiring.

### Non-negotiable engineering rules

1. **Run the full verification gate after every phase:**
   ```bash
   pnpm typecheck && pnpm test
   ```
   Fix failures before moving on. Do not skip.

2. **Never run** `npm run dev`, `npm run build`, or `npm run start` (project rule). Use typecheck + unit tests + Playwright only.

3. **Minimal diffs** — match existing patterns (`apps/web` pages/hooks/stores, `packages/core` pure logic, `apps/server` Fastify routes). No new frameworks.

4. **No secrets in git.** No `.env` commits.

5. **MongoDB is optional** — all user features must degrade gracefully when `MONGODB_URI` is unset (503 from API → show login hint, localStorage fallback where specified).

6. **MEXC spot only** — do not add Binance, do not add futures in this phase (KAG = silver proxy on spot; document in UI).

7. **Commit only if the user asks.** Your deliverable is working code + updated docs.

### Definition of Done (global)

You are **NOT DONE** until ALL of the following are true:

- [ ] Every phase acceptance checklist checked
- [ ] `pnpm typecheck` — 0 errors across all packages
- [ ] `pnpm test` — all unit tests pass (core + server + web)
- [ ] New/changed behavior has unit tests (not just happy path)
- [ ] `docs/PLAN.md`, `docs/API.md`, `README.md` updated to reflect shipped features
- [ ] No console-throwing chart bugs on live candle updates
- [ ] Auth-gated features work logged-out (clear message) and logged-in (full flow)

---

## Product north star

```
Scan setups → Inspect structure → Trade This → Size ladder → Track paper plan
```

What exists today (do not rebuild from scratch):

| Area | Status |
|------|--------|
| MEXC spot scanner, setups, MTF zones, FVG, confidence | ✅ |
| Market detail + lightweight-charts + zone bands | ✅ |
| Live kline WS relay `WS /api/ws/market` | ✅ |
| Ladder simulator + bridge from detail + zone-aware long/short | ✅ |
| Auth API (register/login/me) | ✅ |
| Watchlist API `GET/POST/DELETE /watchlist` | ✅ backend only |
| Preferences API `GET/PATCH /preferences` | ✅ backend only |
| Order blocks detection | ✅ panel only, not on chart |
| FVG mitigation | ✅ wick-touch only |
| Demo/paper trading | ❌ |
| Watchlist UI | ❌ |
| Preferences UI | ❌ |
| Order blocks on chart | ❌ |
| FVG 50% CE mitigation toggle | ❌ |

---

## Architecture reference (do not violate)

```
packages/core/     Pure analysis — no fetch, no React
apps/server/       Fastify, exchanges/mexc/, services/market/, ws/market-gateway.ts
apps/web/          React 19, Vite, Zustand, axios, lightweight-charts
```

**Frontend patterns:**
- API routes: `apps/web/src/utils/api.routes.ts`
- Axios + JWT: `apps/web/src/utils/axios.instance.ts` (reads `alertrade.auth` from localStorage)
- Auth store: `apps/web/src/stores/auth.store.ts`
- Pages: `apps/web/src/pages/`
- Hooks: `apps/web/src/hooks/`
- Chart primitive: `apps/web/src/components/market-chart/zone-bands-primitive.ts`

**Existing preference schema** (`apps/server/src/auth.ts`):
```typescript
{
  defaultChartInterval: string   // '1h'
  showFvgs: boolean              // false
  unmitigatedOnly: boolean       // true
  pageLimit: number              // 25
}
```
Extend with ladder defaults in Phase 2 — see spec.

---

# PHASE 1 — Watchlist UI (P0)

## Objective
Users can star/unstar symbols on dashboard and detail; filter dashboard to watchlist; persist via API when logged in, localStorage when not.

## Implementation spec

### 1.1 Core types (`packages/core/src/user.ts` or extend existing)
```typescript
export type UserPreferences = {
  defaultChartInterval: ChartInterval
  showFvgs: boolean
  unmitigatedOnly: boolean
  showSr: boolean
  showHtfFvgs: boolean
  useTouchSpan: boolean
  pageLimit: number
  defaultLadderEntries: 2 | 3 | 4 | 5
  defaultRiskBudget: number
  defaultLeverage: number
}
```
Share types between server and web via `@alertrade/core` — update server `auth.ts` to import from core (single source of truth).

### 1.2 Zustand store `apps/web/src/stores/watchlist.store.ts`
- State: `symbols: string[]`, `loading`, `error`, `source: 'api' | 'local'`
- Actions: `fetchWatchlist()`, `toggleSymbol(symbol)`, `isWatched(symbol)`
- **Logged in:** `GET/POST/DELETE /watchlist` via axios
- **Logged out:** persist to `localStorage` key `alertrade.watchlist`
- On login: merge local → API (union, dedupe), clear local
- On logout: keep local copy optional (symbols remain visible locally)

### 1.3 UI components
- `WatchlistStar.tsx` — star button, `data-testid="watchlist-star-{symbol}"`
- Dashboard row: star before symbol name
- MarketDetail header: star next to symbol
- Dashboard filter chip: **All | Watchlist** (`data-testid="filter-watchlist"`)
  - Watchlist mode: filter current page client-side OR pass symbols to API (prefer client filter on watched set fetched from store; if empty show empty state)

### 1.4 AppLayout
- Show login/account link (use auth store)
- If logged in: email truncated + logout
- If Mongo unavailable and user tries watchlist API: toast/banner “Watchlist sync requires MongoDB”

## Phase 1 acceptance

- [ ] Star toggles on dashboard and detail
- [ ] Watchlist filter shows only starred pairs
- [ ] Logged-in user: refresh page → stars persist from API
- [ ] Logged-out user: stars persist in localStorage
- [ ] Login merges local watchlist to server
- [ ] Tests: `watchlist.store.test.ts` or component tests with mocked axios
- [ ] `pnpm typecheck && pnpm test` pass

---

# PHASE 2 — Preferences UI (P0)

## Objective
User settings page + wire defaults into Dashboard, MarketDetail, LadderSimulator.

## Implementation spec

### 2.1 Extend server preferences
- Extend `UserPreferences` in core + `DEFAULT_PREFS` in server
- Add fields: `showSr`, `showHtfFvgs`, `useTouchSpan`, `defaultLadderEntries`, `defaultRiskBudget`, `defaultLeverage`
- Update `auth-routes.ts` PrefsSchema

### 2.2 Zustand store `apps/web/src/stores/preferences.store.ts`
- `fetchPreferences()`, `updatePreferences(patch)`
- Local fallback mirror in `localStorage` `alertrade.prefs` when logged out
- On login: PATCH server with local overrides if server has defaults only

### 2.3 Settings page `apps/web/src/pages/Settings.tsx`
Route: `/settings` (private-ish — redirect to login if no mongo? Or allow local prefs editing always)

Sections:
1. **Chart defaults** — interval, show FVG, unmitigated only, S/R, HTF FVG, touch span
2. **Scanner defaults** — page limit (25/50/100)
3. **Ladder defaults** — entries count, risk budget, leverage

`data-testid="settings-page"`

### 2.4 Wire preferences into pages
- `MarketDetail`: initialize toggles + interval from prefs store on mount; debounce PATCH on change (300ms)
- `Dashboard`: initialize page limit from prefs
- `LadderSimulator`: initialize risk/leverage/entries from prefs

### 2.5 AppLayout nav link to Settings

## Phase 2 acceptance

- [ ] Change default interval in settings → new detail pages open with that interval
- [ ] Toggle showFvgs in settings → detail chart reflects it
- [ ] Ladder defaults apply on fresh load
- [ ] Logged-in: prefs survive refresh via API
- [ ] Logged-out: prefs in localStorage
- [ ] Tests for preferences store + Settings page render
- [ ] `pnpm typecheck && pnpm test` pass

---

# PHASE 3 — Chart polish: Order blocks + FVG CE mode (P1)

## Objective
Visualize order blocks on chart; optional FVG mitigation via 50% CE (consequent encroachment) in addition to wick-touch.

## Implementation spec

### 3.1 Order blocks on chart
- Add `orderBlocksToBands()` in `apps/web/src/components/market-chart/ob-styles.ts` (mirror `fvg-styles.ts`)
- Bull OB: amber fill; Bear OB: violet fill; mitigated = lower opacity
- Extend `buildChartBands()` or parallel primitive layer in `use-market-chart.ts`
- Toggle on detail page: **Order blocks** (`data-testid="toggle-order-blocks"`)
- Respect `timeFrom` = `formedAt` for band left edge (like ladder confirmation band)

### 3.2 FVG 50% CE mitigation mode (`packages/core/src/fvg.ts`)
- Add option `mitigationMode: 'wick' | 'ce50'` to `FvgAnalysisOptions`
- **wick** (current): price trades through full gap
- **ce50**: mitigated when price touches gap midpoint (`mid`)
- Export helper `isFvgMitigated(fvg, candle, mode)`
- Unit tests in `packages/core/src/fvg.test.ts` for both modes

### 3.3 UI toggle on MarketDetail
- **FVG mitigation: Wick | 50% CE** — small chip group
- Pass mode into structure hook / re-filter displayed FVGs client-side OR add query param to structure endpoint (`fvgMitigation=ce50`) — prefer **client-side recompute** from raw candles if structure response includes all gaps; otherwise extend server pass-through

## Phase 3 acceptance

- [ ] Order block zones visible on chart when toggle on
- [ ] CE50 mode changes which FVGs show as unmitigated (unit tested in core)
- [ ] Toggles persist via preferences (`fvgMitigationMode` add to UserPreferences)
- [ ] `pnpm typecheck && pnpm test` pass

---

# PHASE 4 — Demo / Paper Trading Phase 1 (P1)

## Objective
From ladder simulator, user saves a **trade plan** and tracks live status vs price (entries filled, SL/TP hit) using existing WS — no real orders.

## Implementation spec

### 4.1 Core model (`packages/core/src/paper-trade.ts`)
```typescript
export type PaperTradeStatus = 'pending' | 'active' | 'stopped' | 'completed' | 'cancelled'

export type PaperTradePlan = {
  id: string
  symbol: string
  exchange: 'mexc'
  mode: 'long' | 'short'
  createdAt: string
  chartInterval: ChartInterval
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  entries: { index: number; price: number; weight: number; filled: boolean; filledAt?: string }[]
  riskBudget: number
  leverage: number
  status: PaperTradeStatus
  exitReason?: 'sl' | 'tp' | 'manual'
  closedAt?: string
  bridgeSnapshot?: { confidence: number; suggestedMode?: 'long' | 'short' }
}
```

Pure functions:
- `createPaperTradeFromLadder(...)` 
- `evaluatePaperTrade(plan, lastPrice): PaperTradePlan` — mark entries filled when price crosses levels (mode-aware), detect SL/TP hit
- `paperTradePnl(plan, lastPrice)` — unrealized + realized

Unit tests for fill logic long/short, partial fills, SL before all entries.

### 4.2 Persistence
**Logged in:** Mongo collection `paper_trades` — new routes:
```
GET    /paper-trades
POST   /paper-trades          body: plan without id
GET    /paper-trades/:id
PATCH  /paper-trades/:id      cancel / manual close
```
**Logged out:** `localStorage` `alertrade.paper-trades` array

### 4.3 Web UI
- `LadderSimulator.tsx`: **Save paper plan** button when `parsed` valid (`data-testid="save-paper-plan"`)
- New page `/trades` — list active/completed plans
- New page `/trades/:id` — detail with:
  - Mini ladder chart (reuse LadderPriceChart)
  - Live price via `useMexcKline`
  - Entry fill checklist (✓ when filled)
  - Status badge: Pending / Active / SL / TP / Cancelled
  - P&L display (use existing `fmtUsd` helpers)
- Auto-evaluate on WS tick: call `evaluatePaperTrade` in hook `use-paper-trade.ts`

### 4.4 AppLayout nav: **Trades**

## Phase 4 acceptance

- [ ] Save plan from ladder → appears on /trades
- [ ] Live price updates entry fill states (simulated — price touch logic)
- [ ] SL hit → status stopped; TP hit → status completed
- [ ] Works logged-out (localStorage) and logged-in (API)
- [ ] Core unit tests for fill/exit logic ≥ 8 cases
- [ ] `pnpm typecheck && pnpm test` pass

---

# PHASE 5 — Ladder & live chart hardening (P1)

## Objective
No regressions on work already shipped; document it.

## Implementation spec

### 5.1 Verify and fix if broken
- Live candle merge: `mergeLiveCandle`, `canApplyLiveCandle`, `applyLiveCandleUpdate` in `to-candles.ts`
- Alternate setup decoupling: `buildLadderPrefillForMode` with `LadderPrefillContext`
- Zone-aware scenario prefills (support/resistance)
- Commodity search aliases (`xag` → KAG) in `packages/core/src/commodity-aliases.ts`

### 5.2 Tests to add if missing
- `LadderSimulator.test.tsx` — toggle short/long with mocked bridge
- `merge-live-candle.test.ts` — already exists, ensure coverage
- `paper-trade.test.ts` — Phase 4

### 5.3 E2E (`e2e/app.spec.ts`) extend
- Dashboard search `xag` finds Silver (KAG)
- Detail → Trade This → Ladder loads (`data-testid="ladder-simulator"`)
- Optional: save paper plan flow

## Phase 5 acceptance

- [ ] No `Cannot update oldest data` errors (guarded live updates)
- [ ] E2E passes: `pnpm test:e2e` (requires server running — document in test README or use webServer in playwright.config if configured)
- [ ] `pnpm typecheck && pnpm test` pass

---

# PHASE 6 — Documentation sync (required)

Update these files to match reality:

### `docs/PLAN.md`
Move to **Implemented**:
- Ladder simulator + Trade This bridge
- Live MEXC WS klines
- Zone-aware ladder prefill + alternate setup
- Commodity aliases (KAG/silver, XAUT/gold)
- Watchlist UI (Phase 1)
- Preferences UI (Phase 2)
- Order blocks on chart (Phase 3)
- FVG CE50 mode (Phase 3)
- Paper trading Phase 1 (Phase 4)

Keep in **Not implemented**:
- Multi-exchange, futures, backtesting, alerts/push

### `docs/API.md`
- Document extended preferences fields
- Document `/paper-trades` routes
- Note: XAG not on MEXC spot; use KAGUSDT; futures SILVER_USDT not supported

### `README.md`
- Add ladder + paper trading to features list
- Add `/trades`, `/settings` routes

### `docs/ARCHITECTURE.md`
- Add paper trade flow diagram
- Add watchlist/preferences stores

---

# Execution protocol (how you work)

```
┌─────────────────────────────────────────────────────────┐
│  FOR each PHASE 1 → 6:                                  │
│    1. Read existing files listed in spec                │
│    2. Implement completely                              │
│    3. Write tests                                       │
│    4. pnpm typecheck && pnpm test                       │
│    5. Check phase acceptance boxes                      │
│    6. ONLY THEN proceed to next phase                   │
└─────────────────────────────────────────────────────────┘
```

### If blocked
- **MongoDB not running:** implement localStorage path; server returns 503 — UI must still work
- **MEXC API down:** do not mock in production code; tests use fixtures
- **Chart library quirk:** guard updates, never throw to user

### Anti-patterns (instant fail)
- ❌ Star button that only updates local React state without store
- ❌ Settings page that saves to state but not API/localStorage
- ❌ Paper trade that never evaluates fills on live price
- ❌ Order blocks toggle that does nothing on chart
- ❌ “Phase 4 stub” POST route returning hardcoded ID without Mongo/local persistence
- ❌ Skipping tests because “UI only”
- ❌ Updating PLAN.md with ✅ before tests pass

---

# File checklist (expected new/modified)

| File | Phase |
|------|-------|
| `packages/core/src/user.ts` | 1–2 |
| `packages/core/src/paper-trade.ts` | 4 |
| `packages/core/src/fvg.ts` (CE50) | 3 |
| `packages/core/src/commodity-aliases.ts` | exists |
| `apps/web/src/stores/watchlist.store.ts` | 1 |
| `apps/web/src/stores/preferences.store.ts` | 2 |
| `apps/web/src/components/WatchlistStar.tsx` | 1 |
| `apps/web/src/pages/Settings.tsx` | 2 |
| `apps/web/src/pages/Trades.tsx` | 4 |
| `apps/web/src/pages/TradeDetail.tsx` | 4 |
| `apps/web/src/hooks/use-paper-trade.ts` | 4 |
| `apps/web/src/components/market-chart/ob-styles.ts` | 3 |
| `apps/server/src/paper-trade-routes.ts` | 4 |
| `apps/server/src/auth.ts` (prefs import from core) | 2 |
| `apps/web/src/App.tsx` (routes) | 2, 4 |
| `apps/web/src/components/layout/AppLayout.tsx` | 1, 2, 4 |
| `e2e/app.spec.ts` | 5 |
| `docs/PLAN.md`, `API.md`, `README.md`, `ARCHITECTURE.md` | 6 |

---

# Final verification command block

Run exactly this before declaring victory:

```bash
pnpm typecheck
pnpm test
# If server test setup allows:
pnpm test:e2e
```

Report format when finished:

```
## Shipped
- [bullets]

## Tests
- core: N passed
- server: N passed  
- web: N passed
- e2e: N passed (or skipped: reason)

## Manual smoke (only if e2e unavailable)
1. ...
```

---

# Out of scope for this master prompt

Do **not** implement unless explicitly asked in a future prompt:

- MEXC futures / SILVER_USDT contract API
- Binance / Bybit / OKX
- Real order execution or API keys
- Push notifications / Telegram alerts
- Backtesting engine
- Mobile-native apps

---

*This document is the single source of truth for the “finish the product loop” sprint. Execute phases in order. Do not stop half-way.*
