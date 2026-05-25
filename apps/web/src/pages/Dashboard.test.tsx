import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from './Dashboard'

vi.mock('@/hooks/use-market-list', () => ({
  useMarketList: () => ({
    markets: [
      {
        symbol: 'BTCUSDT',
        baseAsset: 'BTC',
        lastPrice: 67000,
        priceChangePercent: 1.2,
        quoteVolume: 2_000_000_000,
        exchange: 'mexc' as const,
        confidence: 82,
        confidenceLevel: 'high' as const,
        confidenceUpdatedAt: '2026-01-01T12:00:00.000Z',
        trend: 'bullish' as const,
        setups: [
          { type: 'near_1d_support' as const, label: 'Near 1D S' },
          { type: 'near_4h_resistance' as const, label: 'Near 4H R' },
          { type: 'bull_near_support' as const, label: 'Bull S' },
          { type: 'confluence' as const, label: 'Confluence' },
        ],
        entryScore: 72,
      },
      {
        symbol: 'ETHUSDT',
        baseAsset: 'ETH',
        lastPrice: 3500,
        priceChangePercent: -0.5,
        quoteVolume: 1_000_000_000,
        exchange: 'mexc' as const,
        confidence: 38,
        confidenceLevel: 'low' as const,
        confidenceUpdatedAt: '2026-01-01T12:00:00.000Z',
        trend: 'ranging' as const,
        setups: [],
        entryScore: 10,
      },
    ],
    meta: {
      page: 1,
      limit: 25,
      total: 400,
      totalPages: 16,
      exchange: 'mexc' as const,
      updatedAt: '2026-01-01T12:00:00.000Z',
    },
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}))

describe('Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders title, stats, and pagination', () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dashboard-title').textContent).toBe('Alertrade')
    expect(screen.getByTestId('stats-bar')).toBeTruthy()
    expect(screen.getByTestId('pagination')).toBeTruthy()
    expect(screen.getByTestId('refresh-btn')).toBeTruthy()
  })

  it('renders crypto list with confidence and view links', () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('market-list')).toBeTruthy()
    expect(document.querySelector('colgroup')).toBeTruthy()
    expect(document.querySelectorAll('thead th').length).toBe(9)
    expect(screen.getByTestId('confidence-BTCUSDT').textContent).toContain('82')
    expect(screen.getByTestId('view-BTCUSDT').getAttribute('href')).toBe('/market/BTCUSDT')
    expect(screen.queryByTestId('last-price')).toBeNull()
    const setupCell = screen.getByTestId('setups-BTCUSDT')
    expect(setupCell.textContent).toContain('Near 1D S')
    expect(setupCell.textContent).toContain('Near 4H R')
    expect(setupCell.textContent).toContain('Bull S')
    expect(setupCell.textContent).toContain('Confluence')
    expect(setupCell.textContent).not.toMatch(/\+/)
  })
})
