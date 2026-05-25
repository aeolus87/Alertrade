import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import MarketDetail from './MarketDetail'

vi.mock('@/components/market-chart/MarketChart', () => ({
  MarketChart: () => <div data-testid="market-chart" />,
}))

vi.mock('@/hooks/use-market-structure', () => ({
  useMarketStructure: () => ({
    data: {
      exchange: 'mexc' as const,
      symbol: 'BTCUSDT',
      interval: '1h',
      lastPrice: 67000,
      confidence: 82,
      confidenceLevel: 'high' as const,
      confidenceUpdatedAt: '2026-01-01T12:00:00.000Z',
      confidenceBreakdown: {
        total: 82,
        factors: [{ label: 'Base score', points: 35 }],
      },
      ticker: {
        symbol: 'BTCUSDT',
        lastPrice: 67000,
        priceChangePercent: 1.2,
        highPrice: 68000,
        lowPrice: 65000,
      },
      structure: {
        trend: { '1d': 'bullish' as const, '4h': 'bullish' as const, '1h': 'bullish' as const },
        majorSupport: {
          low: 62000,
          high: 62800,
          mid: 62400,
          timeframe: '1d' as const,
          touchCount: 3,
          ageBars: 20,
          strength: 78,
          kind: 'support' as const,
        },
        majorResistance: null,
        midSupport: null,
        midResistance: null,
        minorSupport: {
          low: 65000,
          high: 65500,
          mid: 65250,
          timeframe: '1h' as const,
          touchCount: 2,
          ageBars: 10,
          strength: 52,
          kind: 'support' as const,
        },
        minorResistance: null,
        nearbyZones: [],
        swings: [],
      },
      fvgs: {
        all: [
          {
            low: 66000,
            high: 66500,
            mid: 66250,
            direction: 'bullish' as const,
            timeframe: '1h' as const,
            formedAt: 1699990000000,
            status: 'unmitigated' as const,
            ageBars: 12,
          },
        ],
        nearbyUnmitigated: [
          {
            low: 66000,
            high: 66500,
            mid: 66250,
            direction: 'bullish' as const,
            timeframe: '1h' as const,
            formedAt: 1699990000000,
            status: 'unmitigated' as const,
            ageBars: 12,
          },
        ],
        actionable: [
          {
            low: 66000,
            high: 66500,
            mid: 66250,
            direction: 'bullish' as const,
            timeframe: '1h' as const,
            formedAt: 1699990000000,
            status: 'unmitigated' as const,
            ageBars: 12,
          },
        ],
        htf: { '1h': [], '4h': [] },
      },
      structureEvents: [],
      liquidityLevels: [],
      orderBlocks: [],
      setups: [{ type: 'near_1d_support' as const, label: 'Near 1D S' }],
      alerts: [
        { level: 'watch' as const, message: 'Price near 1D support zone', price: 62000 },
        { level: 'info' as const, message: '1D trend is bullish' },
      ],
      candles: [
        {
          openTime: 1700000000000,
          open: 66000,
          high: 67000,
          low: 65500,
          close: 66800,
          volume: 100,
        },
      ],
    },
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}))

describe('MarketDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders MTF zones and confidence', () => {
    render(
      <MemoryRouter initialEntries={['/market/BTCUSDT']}>
        <Routes>
          <Route path="/market/:symbol" element={<MarketDetail />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('detail-confidence').textContent).toContain('High')
    expect(screen.getByTestId('trade-thesis-panel')).toBeTruthy()
    expect(screen.getByTestId('thesis-bias').textContent).toMatch(/Long bias/i)
    expect(screen.getByTestId('thesis-setups').textContent).toContain('Near 1D S')
    expect(screen.getByTestId('structure-alerts-panel')).toBeTruthy()
    fireEvent.click(screen.getByTestId('detail-confidence'))
    expect(screen.getByTestId('confidence-breakdown')).toBeTruthy()
    expect(screen.getByTestId('market-chart')).toBeTruthy()
    expect(screen.getByTestId('zones-panel')).toBeTruthy()
    expect(screen.getByTestId('fvg-panel')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /chart options/i }))
    expect(screen.getByTestId('unmitigated-only-toggle')).toBeTruthy()
    expect(screen.getByTestId('major-support').textContent).toContain('62')
    expect(screen.getByTestId('minor-support').textContent).toContain('65')
    expect(screen.getByTestId('trend-4h')).toBeTruthy()
    expect(screen.getByTestId('trade-this-btn').textContent).toMatch(/Trade Long/i)
  })
})
