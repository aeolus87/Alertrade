import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import { SETUP_TYPES } from '@alertrade/core'
import {
  normalizeMarketSymbol,
  sanitizeUpstreamError,
  MARKET_SYMBOL_MAX_LENGTH,
  MARKET_SYMBOL_MIN_LENGTH,
} from './exchanges/mexc/symbol.js'
import { marketApiRateLimit } from './plugins/market-api-rate-limit.js'
import {
  fetchKlines,
  fetchMarketListPage,
  fetchMarketStructure,
  fetchTicker,
  isValidSymbol,
  marketsToCsv,
} from './services/market/index.js'

const ExchangeSchema = Type.Literal('mexc')

const CandleSchema = Type.Object({
  open: Type.Number(),
  high: Type.Number(),
  low: Type.Number(),
  close: Type.Number(),
  volume: Type.Number(),
  openTime: Type.Number(),
})

const SwingPointSchema = Type.Object({
  price: Type.Number(),
  time: Type.Number(),
  type: Type.Union([Type.Literal('high'), Type.Literal('low')]),
})

const SrZoneSchema = Type.Object({
  low: Type.Number(),
  high: Type.Number(),
  mid: Type.Number(),
  timeframe: Type.Union([Type.Literal('1d'), Type.Literal('4h'), Type.Literal('1h')]),
  touchCount: Type.Number(),
  ageBars: Type.Number(),
  strength: Type.Number(),
  kind: Type.Union([Type.Literal('support'), Type.Literal('resistance')]),
  firstTouchTime: Type.Optional(Type.Number()),
  lastTouchTime: Type.Optional(Type.Number()),
})

const FvgSchema = Type.Object({
  low: Type.Number(),
  high: Type.Number(),
  mid: Type.Number(),
  direction: Type.Union([Type.Literal('bullish'), Type.Literal('bearish')]),
  timeframe: Type.Union([
    Type.Literal('1m'),
    Type.Literal('5m'),
    Type.Literal('15m'),
    Type.Literal('1h'),
    Type.Literal('4h'),
    Type.Literal('1d'),
  ]),
  formedAt: Type.Number(),
  status: Type.Union([Type.Literal('unmitigated'), Type.Literal('mitigated')]),
  mitigatedAt: Type.Optional(Type.Number()),
  ageBars: Type.Number(),
  confluenceScore: Type.Optional(Type.Number()),
})

const FvgAnalysisSchema = Type.Object({
  all: Type.Array(FvgSchema),
  nearbyUnmitigated: Type.Array(FvgSchema),
  actionable: Type.Array(FvgSchema),
  htf: Type.Object({
    '1h': Type.Array(FvgSchema),
    '4h': Type.Array(FvgSchema),
  }),
})

const MarketStructureSchema = Type.Object({
  trend: Type.Object({
    '1d': Type.Union([Type.Literal('bullish'), Type.Literal('bearish'), Type.Literal('ranging')]),
    '4h': Type.Union([Type.Literal('bullish'), Type.Literal('bearish'), Type.Literal('ranging')]),
    '1h': Type.Union([Type.Literal('bullish'), Type.Literal('bearish'), Type.Literal('ranging')]),
  }),
  majorSupport: Type.Union([SrZoneSchema, Type.Null()]),
  majorResistance: Type.Union([SrZoneSchema, Type.Null()]),
  midSupport: Type.Union([SrZoneSchema, Type.Null()]),
  midResistance: Type.Union([SrZoneSchema, Type.Null()]),
  minorSupport: Type.Union([SrZoneSchema, Type.Null()]),
  minorResistance: Type.Union([SrZoneSchema, Type.Null()]),
  nearbyZones: Type.Array(SrZoneSchema),
  swings: Type.Array(SwingPointSchema),
})

const SetupTagSchema = Type.Object({
  type: Type.Union(SETUP_TYPES.map((s) => Type.Literal(s))),
  label: Type.String(),
})

const MarketAlertSchema = Type.Object({
  level: Type.Union([Type.Literal('info'), Type.Literal('watch'), Type.Literal('caution')]),
  message: Type.String(),
  price: Type.Optional(Type.Number()),
})

const TickerSchema = Type.Object({
  symbol: Type.String(),
  lastPrice: Type.Number(),
  priceChangePercent: Type.Number(),
  highPrice: Type.Number(),
  lowPrice: Type.Number(),
})

const MarketListItemSchema = Type.Object({
  symbol: Type.String(),
  baseAsset: Type.String(),
  lastPrice: Type.Number(),
  priceChangePercent: Type.Number(),
  quoteVolume: Type.Number(),
  exchange: ExchangeSchema,
  confidence: Type.Number(),
  confidenceLevel: Type.Union([Type.Literal('high'), Type.Literal('medium'), Type.Literal('low')]),
  confidenceUpdatedAt: Type.String(),
  trend: Type.Union([Type.Literal('bullish'), Type.Literal('bearish'), Type.Literal('ranging')]),
  setups: Type.Array(SetupTagSchema),
  entryScore: Type.Number(),
})

const MarketListMetaSchema = Type.Object({
  page: Type.Number(),
  limit: Type.Number(),
  total: Type.Number(),
  totalPages: Type.Number(),
  exchange: ExchangeSchema,
  updatedAt: Type.String(),
  stale: Type.Optional(Type.Boolean()),
})

const ConfidenceLevelSchema = Type.Union([
  Type.Literal('high'),
  Type.Literal('medium'),
  Type.Literal('low'),
])

const ListQuerySchema = Type.Object({
  page: Type.Optional(Type.Number({ default: 1, minimum: 1 })),
  limit: Type.Optional(Type.Number({ default: 25, minimum: 1, maximum: 100 })),
  search: Type.Optional(Type.String({ default: '' })),
  filter: Type.Optional(
    Type.Union([Type.Literal('all'), Type.Literal('gainers'), Type.Literal('losers')], {
      default: 'all',
    }),
  ),
  confidence: Type.Optional(
    Type.Union(
      [Type.Literal('all'), Type.Literal('high'), Type.Literal('medium'), Type.Literal('low')],
      { default: 'all' },
    ),
  ),
  sort: Type.Optional(
    Type.Union(
      [
        Type.Literal('confidence'),
        Type.Literal('volume'),
        Type.Literal('change'),
        Type.Literal('name'),
        Type.Literal('entry'),
      ],
      { default: 'volume' },
    ),
  ),
  setup: Type.Optional(Type.String({ default: '' })),
  setupMode: Type.Optional(
    Type.Union([Type.Literal('and'), Type.Literal('or')], { default: 'or' }),
  ),
})

const SymbolParamSchema = Type.Object({
  symbol: Type.String({
    minLength: MARKET_SYMBOL_MIN_LENGTH,
    maxLength: MARKET_SYMBOL_MAX_LENGTH,
    pattern: '^[A-Za-z0-9]{1,20}USDT$',
  }),
})

const ErrorSchema = Type.Object({ error: Type.String() })

function upstreamErrorMessage(err: unknown, fallback: string): string {
  return sanitizeUpstreamError(err, fallback)
}

function parseSetupQuery(setup?: string) {
  if (!setup?.trim()) return []
  return setup.split(',').filter(Boolean) as import('@alertrade/core').SetupType[]
}

export const marketRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  await fastify.register(marketApiRateLimit)

  fastify.get(
    '/markets/list',
    {
      schema: {
        querystring: ListQuerySchema,
        response: {
          200: Type.Object({
            markets: Type.Array(MarketListItemSchema),
            meta: MarketListMetaSchema,
          }),
          502: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        return await fetchMarketListPage({
          page: request.query.page ?? 1,
          limit: request.query.limit ?? 25,
          search: request.query.search,
          filter: request.query.filter,
          confidence: request.query.confidence,
          sort: request.query.sort,
          setup: parseSetupQuery(request.query.setup),
          setupMode: request.query.setupMode,
        })
      } catch (err) {
        fastify.log.error(err)
        return reply
          .status(502)
          .send({ error: upstreamErrorMessage(err, 'Failed to fetch market list') })
      }
    },
  )

  fastify.get(
    '/markets/list/export',
    {
      schema: {
        querystring: ListQuerySchema,
        response: {
          200: Type.String(),
          502: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await fetchMarketListPage({
          page: 1,
          limit: 100,
          search: request.query.search,
          filter: request.query.filter,
          confidence: request.query.confidence,
          sort: request.query.sort,
          setup: parseSetupQuery(request.query.setup),
          setupMode: request.query.setupMode,
        })
        reply.header('Content-Type', 'text/csv')
        reply.header('Content-Disposition', 'attachment; filename="alertrade-scan.csv"')
        return marketsToCsv(result.markets)
      } catch (err) {
        fastify.log.error(err)
        return reply
          .status(502)
          .send({ error: upstreamErrorMessage(err, 'Failed to export market list') })
      }
    },
  )

  fastify.get(
    '/markets/:symbol/candles',
    {
      schema: {
        params: SymbolParamSchema,
        querystring: Type.Object({
          interval: Type.Optional(Type.String({ default: '1h' })),
          limit: Type.Optional(Type.Number({ default: 200, minimum: 10, maximum: 1000 })),
        }),
        response: {
          200: Type.Object({
            symbol: Type.String(),
            interval: Type.String(),
            candles: Type.Array(CandleSchema),
          }),
          400: ErrorSchema,
          502: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const symbol = normalizeMarketSymbol(request.params.symbol)
      const interval = request.query.interval ?? '1h'
      const limit = request.query.limit ?? 200

      if (!symbol) {
        return reply.status(400).send({ error: 'Invalid symbol format' })
      }

      try {
        if (!(await isValidSymbol(symbol))) {
          return reply.status(400).send({ error: 'Symbol not allowed on MEXC' })
        }
        const candles = await fetchKlines(symbol, interval, limit)
        return { symbol, interval, candles }
      } catch (err) {
        fastify.log.error(err)
        return reply
          .status(502)
          .send({ error: upstreamErrorMessage(err, 'Failed to fetch market data') })
      }
    },
  )

  fastify.get(
    '/markets/:symbol/ticker',
    {
      schema: {
        params: SymbolParamSchema,
        querystring: Type.Object({}),
        response: {
          200: TickerSchema,
          400: ErrorSchema,
          502: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const symbol = normalizeMarketSymbol(request.params.symbol)

      if (!symbol) {
        return reply.status(400).send({ error: 'Invalid symbol format' })
      }

      try {
        if (!(await isValidSymbol(symbol))) {
          return reply.status(400).send({ error: 'Symbol not allowed on MEXC' })
        }
        return await fetchTicker(symbol)
      } catch (err) {
        fastify.log.error(err)
        return reply
          .status(502)
          .send({ error: upstreamErrorMessage(err, 'Failed to fetch ticker') })
      }
    },
  )

  fastify.get(
    '/markets/:symbol/structure',
    {
      schema: {
        params: SymbolParamSchema,
        querystring: Type.Object({
          interval: Type.Optional(Type.String({ default: '1h' })),
          limit: Type.Optional(Type.Number({ default: 200, minimum: 10, maximum: 1000 })),
        }),
        response: {
          200: Type.Object({
            exchange: ExchangeSchema,
            symbol: Type.String(),
            interval: Type.String(),
            lastPrice: Type.Number(),
            confidence: Type.Number(),
            confidenceLevel: ConfidenceLevelSchema,
            confidenceBreakdown: Type.Object({
              total: Type.Number(),
              factors: Type.Array(Type.Object({ label: Type.String(), points: Type.Number() })),
            }),
            confidenceUpdatedAt: Type.String(),
            ticker: TickerSchema,
            structure: MarketStructureSchema,
            fvgs: FvgAnalysisSchema,
            structureEvents: Type.Array(
              Type.Object({
                type: Type.Union([Type.Literal('bos'), Type.Literal('choch')]),
                direction: Type.Union([Type.Literal('bullish'), Type.Literal('bearish')]),
                price: Type.Number(),
                time: Type.Number(),
                timeframe: Type.Union([Type.Literal('1h'), Type.Literal('4h'), Type.Literal('1d')]),
                label: Type.String(),
              }),
            ),
            liquidityLevels: Type.Array(
              Type.Object({
                price: Type.Number(),
                type: Type.Union([Type.Literal('equal_highs'), Type.Literal('equal_lows')]),
                touchCount: Type.Number(),
                swept: Type.Boolean(),
                time: Type.Number(),
                label: Type.String(),
              }),
            ),
            orderBlocks: Type.Array(
              Type.Object({
                low: Type.Number(),
                high: Type.Number(),
                mid: Type.Number(),
                direction: Type.Union([Type.Literal('bullish'), Type.Literal('bearish')]),
                formedAt: Type.Number(),
                status: Type.Union([Type.Literal('unmitigated'), Type.Literal('mitigated')]),
                label: Type.String(),
              }),
            ),
            alerts: Type.Array(MarketAlertSchema),
            setups: Type.Array(SetupTagSchema),
            newsRisk: Type.Object({
              level: Type.Union([
                Type.Literal('none'),
                Type.Literal('elevated'),
                Type.Literal('high'),
              ]),
              available: Type.Boolean(),
              nextHighImpact: Type.Union([
                Type.Object({
                  title: Type.String(),
                  country: Type.String(),
                  time: Type.Number(),
                }),
                Type.Null(),
              ]),
            }),
            entryScore: Type.Number(),
            candles: Type.Array(CandleSchema),
          }),
          400: ErrorSchema,
          502: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const symbol = normalizeMarketSymbol(request.params.symbol)
      const interval = request.query.interval ?? '1h'
      const limit = request.query.limit ?? 200

      if (!symbol) {
        return reply.status(400).send({ error: 'Invalid symbol format' })
      }

      try {
        if (!(await isValidSymbol(symbol))) {
          return reply.status(400).send({ error: 'Symbol not allowed on MEXC' })
        }
        return await fetchMarketStructure(symbol, interval, limit)
      } catch (err) {
        fastify.log.error(err)
        return reply
          .status(502)
          .send({ error: upstreamErrorMessage(err, 'Failed to fetch market structure') })
      }
    },
  )
}
