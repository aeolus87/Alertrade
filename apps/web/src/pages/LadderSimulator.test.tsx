import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { LadderBridgePayload } from '@alertrade/core'
import LadderSimulator from './LadderSimulator'

vi.mock('@/components/ladder/LadderPriceChart', () => ({
  LadderPriceChart: () => <div data-testid="ladder-price-chart" />,
}))

const bridgePayload: LadderBridgePayload = {
  symbol: 'GWEIUSDT',
  exchange: 'mexc',
  tradingViewSymbol: 'MEXC:GWEIUSDT',
  chartInterval: '1h',
  lastPrice: 0.1151,
  changePct: -2,
  confidence: 55,
  trends: { '1d': 'bullish', '4h': 'bearish', '1h': 'bearish' },
  sparkline: [0.12, 0.118, 0.115],
  prefill: {
    mode: 'short',
    rangeStart: 0.1153,
    rangeEnd: 0.121,
    stopLoss: 0.125,
    takeProfit: 0.1,
  },
  applyFields: 'full',
  conflictingSignals: true,
  structureWarnings: ['1D and 4H trends conflict — verify direction manually.'],
  suggestedMode: 'short',
  structure: {
    trend: { '1d': 'bullish', '4h': 'bearish', '1h': 'bearish' },
    majorSupport: {
      low: 0.1,
      high: 0.105,
      mid: 0.1025,
      timeframe: '1d',
      touchCount: 2,
      ageBars: 10,
      strength: 70,
      kind: 'support',
    },
    majorResistance: {
      low: 0.13,
      high: 0.14,
      mid: 0.135,
      timeframe: '1d',
      touchCount: 2,
      ageBars: 8,
      strength: 65,
      kind: 'resistance',
    },
    midSupport: null,
    midResistance: null,
    minorSupport: null,
    minorResistance: null,
    nearbyZones: [],
    swings: [],
  },
}

vi.mock('@/utils/ladder-bridge-storage', () => ({
  loadLadderBridge: () => bridgePayload,
  normalizeBridgePayload: (p: LadderBridgePayload) => p,
  saveLadderBridge: vi.fn(),
  priceToInput: (n: number) => String(n),
}))

describe('LadderSimulator', () => {
  afterEach(() => cleanup())

  it('renders simulator with default short ladder results', () => {
    render(
      <MemoryRouter>
        <LadderSimulator />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('ladder-simulator')).toBeTruthy()
    expect(screen.getByTestId('mode-short')).toBeTruthy()
    expect(screen.getByTestId('ladder-summary')).toBeTruthy()
    expect(screen.getByTestId('ladder-table')).toBeTruthy()
    expect(screen.getByTestId('alternate-setup-long')).toBeTruthy()
    expect(screen.getByText('Smart Ladder Entry Simulator')).toBeTruthy()
  })

  it('shows alternate setup and applies it on toggle', () => {
    render(
      <MemoryRouter>
        <LadderSimulator />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('alternate-setup-long')).toBeTruthy()
    expect(screen.queryByTestId('alternate-setup-short')).toBeNull()

    fireEvent.click(screen.getByTestId('apply-long-setup'))

    expect(screen.getByTestId('mode-long').className).toMatch(/bg-neutral-100/)
    expect(screen.getByTestId('alternate-setup-short')).toBeTruthy()
    expect(screen.queryByTestId('alternate-setup-long')).toBeNull()
  })
})
