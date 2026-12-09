import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Backtests from './Backtests'
import BacktestDetail from './BacktestDetail'
import { useApiResource, type ApiResource } from '@/hooks/use-api-resource'
import { metrics, runDetail, runSummary, strategyValidation } from '@/utils/backtest-test-fixtures'
import { BACKTEST_RUN_COMMAND } from '@/utils/backtest-format'

vi.mock('@/hooks/use-api-resource', () => ({ useApiResource: vi.fn() }))
vi.mock('@/components/backtests/EquityChart', () => ({
  EquityChart: () => <div data-testid="equity-chart" />,
}))

function resource<T>(data: T | null, extra: Partial<ApiResource<T>> = {}): ApiResource<T> {
  return {
    data,
    error: null,
    notFound: false,
    loading: false,
    updatedAt: 1,
    refresh: vi.fn(),
    ...extra,
  }
}

const mocked = vi.mocked(useApiResource)

describe('Backtests list page', () => {
  afterEach(() => cleanup())

  beforeEach(() => {
    mocked.mockReset()
  })

  it('lists runs with R metrics and a Not validated badge on every run', () => {
    mocked.mockReturnValue(
      resource({
        runs: [
          runSummary({ strategyId: 'TEAM-01', runId: 'r1', expectancyR: -0.393, totalR: -774.7 }),
          runSummary({ strategyId: 'PA-14', runId: 'r2', expectancyR: 0.7267, totalR: 10.17 }),
        ],
        unreadable: [],
      }),
    )
    render(
      <MemoryRouter>
        <Backtests />
      </MemoryRouter>,
    )
    const table = screen.getByTestId('backtests-table')
    expect(within(table).getAllByTestId('not-validated-badge')).toHaveLength(2)
    const row = screen.getByTestId('run-row-TEAM-01-r1')
    expect(within(row).getByText('-0.39R')).toBeTruthy()
    expect(within(row).getByText('-774.70R')).toBeTruthy()
    expect(within(row).getByText('8.50%')).toBeTruthy()
    expect(within(row).getByText('41.00%')).toBeTruthy()
    expect(within(row).getByRole('link', { name: 'TEAM-01' }).getAttribute('href')).toBe(
      '/backtests/TEAM-01/r1',
    )
  })

  it('sorts by expectancy, total R and max drawdown', () => {
    mocked.mockReturnValue(
      resource({
        runs: [
          runSummary({ runId: 'a', expectancyR: 0.1, totalR: 50, maxDrawdownPct: 20 }),
          runSummary({ runId: 'b', expectancyR: 0.5, totalR: 5, maxDrawdownPct: 40 }),
          runSummary({ runId: 'c', expectancyR: -0.1, totalR: 20, maxDrawdownPct: 2 }),
        ],
        unreadable: [],
      }),
    )
    render(
      <MemoryRouter>
        <Backtests />
      </MemoryRouter>,
    )
    const order = () =>
      screen.getAllByTestId(/^run-row-/).map((el) => el.getAttribute('data-testid')!.slice(-1))
    expect(order()).toEqual(['a', 'b', 'c'])
    fireEvent.click(screen.getByTestId('sort-expectancyR'))
    expect(order()).toEqual(['b', 'a', 'c'])
    fireEvent.click(screen.getByTestId('sort-expectancyR'))
    expect(order()).toEqual(['c', 'a', 'b'])
    fireEvent.click(screen.getByTestId('sort-totalR'))
    expect(order()).toEqual(['a', 'c', 'b'])
    fireEvent.click(screen.getByTestId('sort-maxDrawdownPct'))
    expect(order()).toEqual(['c', 'a', 'b'])
  })

  it("shows the strategy's latest verdict instead of Not validated when there is one", () => {
    mocked.mockReturnValue(
      resource({
        runs: [
          runSummary({ strategyId: 'TEAM-01', runId: 'r1' }),
          runSummary({
            strategyId: 'PA-14',
            runId: 'r2',
            validation: {
              verdict: 'FAIL',
              stage: 'is',
              folder: 'validate-is-20261208-060000-deadbeef',
              startedAt: '2026-12-08T06:00:00.000Z',
              paramsMatch: false,
            },
          }),
        ],
        unreadable: [],
      }),
    )
    render(
      <MemoryRouter>
        <Backtests />
      </MemoryRouter>,
    )
    const validated = screen.getByTestId('run-row-PA-14-r2')
    expect(within(validated).queryByTestId('not-validated-badge')).toBeNull()
    expect(within(validated).getByTestId('validation-badge').textContent).toBe('FAIL· other params')
    const unvalidated = screen.getByTestId('run-row-TEAM-01-r1')
    expect(within(unvalidated).getByTestId('not-validated-badge')).toBeTruthy()
  })

  it('shows the CLI command when there are no runs', () => {
    mocked.mockReturnValue(resource({ runs: [], unreadable: [] }))
    render(
      <MemoryRouter>
        <Backtests />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('backtests-empty')).toBeTruthy()
    expect(screen.getByTestId('cli-command').textContent).toContain(BACKTEST_RUN_COMMAND)
  })

  it('reports unreadable run folders', () => {
    mocked.mockReturnValue(
      resource({
        runs: [],
        unreadable: [{ strategyId: 'X', runId: 'y', error: 'result.json is not valid JSON' }],
      }),
    )
    render(
      <MemoryRouter>
        <Backtests />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('backtests-unreadable').textContent).toContain('X/y')
  })
})

describe('Backtest detail page', () => {
  afterEach(() => cleanup())

  function renderDetail() {
    render(
      <MemoryRouter initialEntries={['/backtests/PA-14/20261208-050422-ec662d8b']}>
        <Routes>
          <Route path="/backtests/:strategyId/:runId" element={<BacktestDetail />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('requests the run and renders metrics, validation slot and sections', () => {
    mocked.mockReset()
    mocked.mockReturnValue(resource(runDetail()))
    renderDetail()
    expect(mocked).toHaveBeenCalledWith(
      '/backtests/PA-14/20261208-050422-ec662d8b',
      expect.anything(),
    )
    expect(screen.getByTestId('backtest-title').textContent).toBe('PA-14')
    expect(screen.getByTestId('validation-slot').textContent).toMatch(/Not validated/)
    const expectancy = screen.getByTestId('metric-expectancy')
    expect(expectancy.textContent).toContain('+0.73R')
    expect(expectancy.textContent).toContain('[-0.41R, +2.26R]')
    expect(screen.getByTestId('ci-note').textContent).toMatch(
      /not statistically distinguishable from zero/,
    )
    expect(screen.getByTestId('equity-chart')).toBeTruthy()
    expect(screen.getByTestId('equity-sampling-note').textContent).toMatch(/downsampled/)
    expect(screen.getByTestId('by-year').textContent).toContain('2020')
    expect(screen.getByTestId('by-symbol').textContent).toContain('BTCUSDT')
    expect(screen.getByTestId('by-side').textContent).toContain('long')
    expect(screen.getByTestId('data-quality').textContent).toContain('OK')
    expect(screen.getByTestId('blocked-reasons').textContent).toContain('max-concurrent')
    expect(screen.getByTestId('run-config').textContent).toContain('maPeriod')
    expect(screen.getByTestId('raw-report').textContent).toContain('# PA-14 report')
  })

  it('shows the validation verdict, gates and a parameter mismatch warning', () => {
    mocked.mockReset()
    mocked.mockReturnValue(
      resource(
        runDetail({
          validation: strategyValidation({
            matchesRun: {
              params: false,
              exchange: true,
              interval: true,
              symbols: true,
              window: false,
            },
          }),
        }),
      ),
    )
    renderDetail()
    const slot = screen.getByTestId('validation-slot')
    expect(within(slot).queryByTestId('not-validated-badge')).toBeNull()
    expect(within(slot).getByTestId('validation-badge').textContent).toContain('FAIL')
    expect(within(slot).getByTestId('validation-gates').textContent).toContain('In-sample edge')
    expect(within(slot).getByTestId('validation-gates').textContent).toContain('not-testable')
    expect(within(slot).getByTestId('validation-mismatch').textContent).toContain('parameters')
    expect(slot.textContent).toContain('validate-is-20261208-060000-deadbeef')
  })

  it('paginates the trades table', () => {
    mocked.mockReset()
    mocked.mockReturnValue(resource(runDetail()))
    renderDetail()
    const table = screen.getByTestId('trades-table')
    expect(within(table).getByText(/Showing 1–50 of 60 trades/)).toBeTruthy()
    fireEvent.click(within(table).getByText('Next'))
    expect(within(table).getByText(/Showing 51–60 of 60 trades/)).toBeTruthy()
  })

  it('says so when the whole CI is below zero', () => {
    mocked.mockReset()
    const detail = runDetail()
    detail.result.metrics = metrics({ trades: 1971, expectancyCI95: [-0.49, -0.3] })
    mocked.mockReturnValue(resource(detail))
    renderDetail()
    expect(screen.getByTestId('ci-note').textContent).toMatch(/below 0R/)
  })

  it('shows a not-found message', () => {
    mocked.mockReset()
    mocked.mockReturnValue(resource(null, { notFound: true, error: 'Run not found' }))
    renderDetail()
    expect(screen.getByTestId('backtest-detail-error').textContent).toMatch(/not found/)
  })
})
