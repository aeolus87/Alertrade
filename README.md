# Alertrade

Crypto **structure scanner** for MEXC USDT spot pairs. Monorepo: Fastify API (`apps/server`), Vite + React (`apps/web`), shared analysis (`packages/core`).

Data from [MEXC](https://api.mexc.com) public API — no API key required. **Not financial advice.**

## Features

- **Setup scanner** — filter pairs by near 1D S/R, open FVG, trend+zone combos, MTF confluence
- **MTF zones** — 1D major, 4H mid, 1H minor with strength scoring
- **FVG analysis** — displacement filter, wick/CE50 mitigation, HTF overlay, order blocks on chart
- **Detail page** — chart (1M–1D), BOS/CHoCH, liquidity, order blocks, confidence breakdown
- **Ladder simulator** — zone-aware prefill, Trade This bridge, save paper plans
- **Paper trading** — track entry fills vs live price on `/trades`
- **Watchlist & settings** — star pairs, `/settings` for chart/scanner/ladder defaults
- **Auth + sync** — optional MongoDB (`MONGODB_URI`); localStorage fallback when unset

## Requirements

- Node.js 22+
- [pnpm](https://pnpm.io) 9

## Setup

```bash
cp .env.example .env
pnpm install
pnpm build
```

### MongoDB (local dev)

`.env.example` includes `MONGODB_URI=mongodb://localhost:27017/alertrade`. With Mongo running, auth, watchlist, preferences, and paper trades sync to the API instead of localStorage only.

```bash
make db:up    # Docker: Mongo 7 on localhost:27017
pnpm dev
```

Without Mongo, the app still runs — signed-in users see a banner and data stays in localStorage.

## Develop

```bash
pnpm dev
```

- Web: [http://localhost:3000](http://localhost:3000)
- API: [http://localhost:4000](http://localhost:4000)

## API (summary)

| Route | Description |
| ----- | ----------- |
| `GET /api/markets/list` | Paginated scanner with setup filters |
| `GET /api/markets/list/export` | CSV export |
| `GET /api/markets/:symbol/structure` | Full structure analysis |
| `POST /api/auth/register` | Create account (MongoDB) |
| `GET /api/watchlist` | User watchlist |
| `GET/PATCH /api/preferences` | User settings |
| `GET/POST /api/paper-trades` | Paper trade plans |

**Web routes:** `/`, `/market/:symbol`, `/ladder`, `/trades`, `/trades/:id`, `/settings`, `/login`

Full reference: [docs/API.md](docs/API.md)

## Quality

```bash
pnpm typecheck
pnpm test
pnpm test:e2e
```

## Docs

- [Product plan](docs/PLAN.md)
- [Setup scanner](docs/SETUP-SCANNER.md)
- [Structure logic](docs/STRUCTURE.md)
- [Architecture](docs/ARCHITECTURE.md)

## Workspace

| Path | Package |
| ---- | ------- |
| `apps/server` | `@alertrade/server` |
| `apps/web` | `@alertrade/web` |
| `packages/core` | `@alertrade/core` |
| `packages/config` | `@alertrade/config` |
