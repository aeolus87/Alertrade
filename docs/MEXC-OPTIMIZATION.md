# MEXC Request Optimization

Audit and hardening pass for dashboard + detail API load, Akamai/WAF resilience, and long-term maintainability.

## What was wrong (request volume)

### Frontend (before)

| Page / hook | Trigger | API call | Poll |
|---|---|---|---|
| Dashboard | mount + filters | `GET /markets/list` | every 10 min, **including hidden tabs** |
| MarketDetail | mount + interval change | `GET /markets/:symbol/structure` | every 10 min, hidden tabs |
| LadderPriceChart | mount | `GET /markets/:symbol/structure` | same hook, duplicate if open |
| MarketChart | WS enabled | `WS /api/ws/market` | per chart (server-side MEXC WS relay) |
| Dashboard | mount | `GET /preferences` | once |
| AppLayout | mount | `GET /health` | once |

**Burst pattern (cold dashboard, default sort=volume, page 1, limit 25):**

- Server fetched all tickers + scored **every row with full MTF** (3 kline sets × 25 symbols).
- Estimated **~77 upstream MEXC REST calls** per cold list load (2 metadata + 75 klines).
- No in-flight deduplication — parallel identical kline keys could hit MEXC multiple times.
- No circuit breaker — repeated 403/429 could retry and amplify blocks.
- Frontend polls continued while tab was hidden.

### Backend (before)

- Single monolithic `client.ts` with cache but no coalescing.
- `withRetry` could add pressure after 403 storms.
- List scoring always used full MTF for default volume sort (later fixed with lazy list scoring).
- No API-side rate limit on `/markets/*`.
- Symbol params accepted arbitrary strings (SSRF-style probing risk on path params).

---

## What changed (file-by-file)

### MEXC client layer (`apps/server/src/exchanges/mexc/`)

| File | Change |
|---|---|
| `cache.ts` | **New** — TTL cache, in-flight coalescing, stale fallback on upstream failure |
| `circuit-breaker.ts` | **New** — opens after 3× 403/429, blocks upstream for 5 min, serves stale cache |
| `budget.ts` | **Existing** — weighted request budget (exchangeInfo=10, all-tickers=40, klines=1) per 10s window |
| `rate-limit.ts` | Max concurrent **3**, min gap **150 ms** between requests |
| `symbol.ts` | **New** — `normalizeMarketSymbol`, `sanitizeUpstreamError` (no HTML Akamai bodies to client) |
| `client.ts` | Uses cache + circuit breaker + budget; `fetchMarketTickers()` returns `{ data, stale }` |

### Market services (`apps/server/src/services/market/`)

| File | Change |
|---|---|
| `scoring.ts` | **`fetchListMarketScore`** — list rows use **1h klines only** (1 call/symbol); detail keeps full MTF |
| `list.ts` | Lazy scoring: default volume sort scores **current page only**; full MTF only when sorting/filtering by confidence or setups |
| `structure.ts` | Reuses MTF score cache; chart klines deduped via shared client cache |

### Routes & plugins

| File | Change |
|---|---|
| `market-routes.ts` | Symbol param schema `^[A-Za-z0-9]+USDT$`; `normalizeMarketSymbol`; sanitized 502 messages; optional `meta.stale` |
| `plugins/market-api-rate-limit.ts` | **New** — 120 req/min/IP on market routes |

### Frontend hooks (`apps/web/src/hooks/`)

| File | Change |
|---|---|
| `use-page-visible.ts` | **New** — Page Visibility API helper |
| `use-market-list.ts` | Client TTL cache + in-flight dedup; **no poll when tab hidden**; background refresh on tab focus |
| `use-market-structure.ts` | Same visibility + client cache/dedup pattern |

### Tooling

| File | Change |
|---|---|
| `apps/server/scripts/benchmark-mexc-load.ts` | Simulates cold/warm dashboard + detail; counts MEXC `fetch` calls |
| `apps/server/package.json` | `pnpm benchmark:mexc` script |

---

## MEXC limits reference

MEXC spot REST (public, unauthenticated):

| Endpoint | Weight (our budget model) | Notes |
|---|---|---|
| `GET /api/v3/exchangeInfo` | 10 | Cached 10 min |
| `GET /api/v3/ticker/24hr` (all) | 40 | Cached 10 min |
| `GET /api/v3/ticker/24hr?symbol=` | 1 | Per-symbol, cached |
| `GET /api/v3/klines` | 1 | Per request; key includes symbol/interval/limit |

Our guardrails:

- **Budget:** max 250 weight / 10 s sliding window
- **Concurrency:** 3 parallel requests, 150 ms spacing
- **Circuit breaker:** 3× 403/429 → open 5 min → stale cache only
- **Server cache TTL:** 10 min (aligned with `CONFIDENCE_CACHE_TTL_MS`)
- **Client poll:** 10 min, paused when document hidden

Official MEXC docs: [https://mexcdevelop.github.io/apidocs/spot_v3_en/](https://mexcdevelop.github.io/apidocs/spot_v3_en/) — IP limits vary; Akamai WAF may block datacenter IPs regardless of documented rate limits.

---

## How to avoid blocks

1. **Do not burst score the full universe** — list uses `fetchListMarketScore` (1 kline) for volume sort; MTF only on visible filters or detail.
2. **Respect cache TTL** — frontend and server both use 10 min; avoid forcing refresh loops.
3. **Keep tab visible or accept stale data** — hidden tabs stop polling; server serves stale on 403 when cache exists.
4. **Set `MEXC_DEV_FALLBACK=1` only for local dev** when MEXC blocks your IP — never in production.
5. **Use VPN/residential IP** if datacenter IP is WAF-blocked persistently.
6. **Monitor circuit state** — repeated 502 with "circuit open" means wait 5 min or check IP reputation.
7. **Run benchmark after changes:** `pnpm --filter @alertrade/server benchmark:mexc`

---

## Benchmark results

Run: `pnpm --filter @alertrade/server benchmark:mexc` (mocked MEXC, 31 USDT pairs, page limit 25).

| Scenario | Before (est.) | After (measured) |
|---|---|---|
| Dashboard list **cold** | 77 MEXC calls | **27 calls** (~65% reduction) |
| Dashboard list **warm** | 0 | **0 calls** |
| Market detail **cold** | 5 calls | **4 calls** |
| Market detail **warm** | 0 | **0 calls** |

Sample run (`2026-05-22`):

```json
{
  "dashboardListCold": { "mexcCalls": 27, "durationMs": 3400, "pageItems": 25 },
  "dashboardListWarm": { "mexcCalls": 0, "durationMs": 2015, "pageItems": 25 },
  "marketDetailCold": { "mexcCalls": 4, "durationMs": 152 },
  "marketDetailWarm": { "mexcCalls": 0, "durationMs": 0 }
}
```

Cold list breakdown (after): 1× exchangeInfo + 1× all tickers + 25× 1h klines (batched 3 at a time with 250 ms stagger).

---

## Remaining risks

| Risk | Mitigation |
|---|---|
| Datacenter IP permanently WAF-blocked | VPN; `MEXC_DEV_FALLBACK=1` for local dev only |
| Confidence/setup filters still score up to 100 symbols with full MTF | Acceptable for explicit filters; consider lowering `MAX_SCORE_SCAN` if needed |
| Multiple browser tabs each poll independently | Client cache reduces duplicate work per tab; server cache absorbs rest |
| WS kline relay separate from REST budget | MEXC WS is one upstream connection; monitor if many symbols subscribed |
| No distributed cache | Single-process memory cache; fine for one server instance |

---

## Verification

```bash
pnpm typecheck && pnpm test
pnpm --filter @alertrade/server benchmark:mexc
```
