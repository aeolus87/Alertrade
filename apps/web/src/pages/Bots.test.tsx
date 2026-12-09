import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Bots from './Bots'
import BotDetail from './BotDetail'
import { useApiResource, type ApiResource } from '@/hooks/use-api-resource'
import { botDetail, botEvents, botList } from '@/utils/backtest-test-fixtures'
import { BOT_START_COMMAND, PAPER_POLL_MS } from '@/utils/backtest-format'

vi.mock('@/hooks/use-api-resource', () => ({ useApiResource: vi.fn() }))

function resource<T>(data: T | null, extra: Partial<ApiResource<T>> = {}): ApiResource<T> {
  return {
    data,
    error: null,
    notFound: false,
    loading: false,
    updatedAt: Date.UTC(2026, 11, 8, 10, 0),
    refresh: vi.fn(),
    ...extra,
  }
}

const mocked = vi.mocked(useApiResource)

describe('Paper bots page', () => {
  beforeEach(() => mocked.mockReset())
  afterEach(() => cleanup())

  it('labels everything as paper and polls every 30 s', () => {
    mocked.mockReturnValue(resource(botList()))
    render(
      <MemoryRouter>
        <Bots />
      </MemoryRouter>,
    )
    expect(PAPER_POLL_MS).toBe(30_000)
    expect(mocked).toHaveBeenCalledWith('/bots', expect.objectContaining({ pollMs: 30_000 }))
    expect(screen.getByTestId('paper-banner').textContent).toContain(
      'PAPER — simulated, no real orders',
    )
  })

  it('renders one card per bot with status, equity and blocked counts', () => {
    mocked.mockReturnValue(resource(botList()))
    render(
      <MemoryRouter>
        <Bots />
      </MemoryRouter>,
    )
    const card = screen.getByTestId('bot-card-team01-majors')
    expect(within(card).getByTestId('bot-running-pill').textContent).toBe('Running')
    expect(card.textContent).toContain('TEAM-01')
    expect(card.textContent).toContain('BTCUSDT')
    expect(card.textContent).toContain('2026-12-08 09:00 UTC')
    expect(card.textContent).toContain('10,040.00')
    expect(card.textContent).toContain('10,050.00')
    expect(card.textContent).toContain('-10.00')
    expect(card.textContent).toContain('+0.25R')
    expect(within(card).getByTestId('bot-blocked-team01-majors').textContent).toContain(
      'shorts-disabled',
    )
    const stale = screen.getByTestId('bot-card-old-bot')
    expect(within(stale).getByTestId('bot-running-pill').textContent).toBe('Stopped (unclean)')
  })

  it('shows the CLI command when there are no bots', () => {
    mocked.mockReturnValue(resource({ ...botList(), bots: [] }))
    render(
      <MemoryRouter>
        <Bots />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('bots-empty')).toBeTruthy()
    expect(screen.getByTestId('cli-command').textContent).toContain(BOT_START_COMMAND)
  })
})

describe('Paper bot detail page', () => {
  beforeEach(() => mocked.mockReset())
  afterEach(() => cleanup())

  it('shows events with the catch-up flag, positions and closed trades', () => {
    mocked.mockImplementation(((path: string | null) =>
      path?.includes('/events')
        ? resource(botEvents())
        : resource(botDetail())) as typeof useApiResource)
    render(
      <MemoryRouter initialEntries={['/bots/team01-majors']}>
        <Routes>
          <Route path="/bots/:id" element={<BotDetail />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(mocked).toHaveBeenCalledWith(
      '/bots/team01-majors',
      expect.objectContaining({ pollMs: 30_000 }),
    )
    expect(mocked).toHaveBeenCalledWith(
      '/bots/team01-majors/events?limit=100',
      expect.objectContaining({ pollMs: 30_000 }),
    )
    expect(screen.getByTestId('paper-banner').textContent).toContain('no real orders')
    expect(screen.getByTestId('bot-title').textContent).toBe('team01-majors')
    const events = screen.getByTestId('bot-events')
    expect(within(events).getByText('catch-up', { selector: 'span' })).toBeTruthy()
    expect(events.textContent).toContain('order-filled')
    expect(screen.getByTestId('open-positions').textContent).toContain('ETHUSDT')
    expect(within(screen.getByTestId('bot-trades')).getByText(/of 2 trades/)).toBeTruthy()
    expect(screen.getByTestId('bot-config').textContent).toContain('emaFast')
  })
})
