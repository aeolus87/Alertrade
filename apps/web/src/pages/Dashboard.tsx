import {
  SETUP_LABELS,
  SETUP_TYPES,
  EXCHANGE_LABELS,
  formatBaseAssetDisplay,
  appMeta,
  type SetupMatchMode,
  type SetupType,
  type MarketListSort,
} from '@alertrade/core'
import { CryptoIcon } from '@/components/CryptoIcon'
import { WatchlistStar } from '@/components/WatchlistStar'
import Pagination from '@/components/Pagination'
import { AlertBanner, EmptyState, PageHeader, PageShell, StatCard, StatGrid } from '@/components/ui/page'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useMarketList } from '@/hooks/use-market-list'
import { usePreferencesStore } from '@/stores/preferences.store'
import { formatPrice, formatVolume, formatConfidenceUpdatedAt } from '@/utils/format'
import { trendLabel } from '@/utils/market-ui'
import { BASE_URL, MARKET_LIST_EXPORT } from '@/utils/api.routes'
import { setupTagClass } from '@/components/market-detail/setup-tags'
import {
  DASHBOARD_TABLE_COLUMNS,
  dashboardCellClass,
  dashboardHeaderClass,
  dashboardTableClass,
} from '@/pages/dashboard-table-columns'
import {
  btnSecondary,
  chipClass,
  confidenceBarClass,
  confidenceDotClass,
  disclosureClass,
  filterChipClass,
  filterLabelClass,
  inputCompactClass,
  panelClass,
  panelHeaderClass,
  tableActionClass,
  tableHeadClass,
  tableRowClass,
} from '@/utils/ui-classes'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWatchlistStore } from '@/stores/watchlist.store'

type FilterMode = 'all' | 'gainers' | 'losers'
type ListFilter = 'all' | 'watchlist'
type ConfidenceFilter = 'all' | 'high' | 'medium' | 'low'

const PRESET_KEY = 'alertrade.scanner-presets'

type ScannerPreset = {
  name: string
  setups: SetupType[]
  setupMode: SetupMatchMode
}

function ToolbarGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 min-w-0 shrink-0">
      <span className={`${filterLabelClass} hidden lg:inline`}>{label}</span>
      <div className="flex flex-wrap items-center gap-1">{children}</div>
    </div>
  )
}

function TableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div className="divide-y divide-neutral-800/60" data-testid="table-skeleton" aria-busy="true" aria-label="Loading markets">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2 animate-pulse motion-reduce:animate-none">
          <div className="h-4 w-4 rounded bg-neutral-800/80" />
          <div className="h-3 flex-1 max-w-[8rem] rounded bg-neutral-800/60" />
          <div className="h-3 w-14 rounded bg-neutral-800/60 ml-auto" />
          <div className="h-3 w-10 rounded bg-neutral-800/60 hidden sm:block" />
          <div className="h-3 w-16 rounded bg-neutral-800/60 hidden md:block" />
        </div>
      ))}
    </div>
  )
}

function ConfidenceCell({
  symbol,
  confidence,
  level,
  updatedAt,
}: {
  symbol: string
  confidence: number
  level: 'high' | 'medium' | 'low'
  updatedAt: string
}) {
  return (
    <div
      className="flex items-center gap-1.5 min-w-0"
      data-testid={`confidence-${symbol}`}
      title={`Updated ${formatConfidenceUpdatedAt(updatedAt)}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${confidenceDotClass(level)}`} aria-hidden />
      <span className="text-neutral-200 tabular-nums text-[11px] w-[2rem] shrink-0 text-left">{confidence}%</span>
      <span className="h-0.5 w-8 shrink-0 rounded-full bg-neutral-800 overflow-hidden" aria-hidden>
        <span className={`block h-full rounded-full ${confidenceBarClass(level)}`} style={{ width: `${confidence}%` }} />
      </span>
    </div>
  )
}

function SetupTags({ symbol, setups }: { symbol: string; setups: { type: SetupType; label: string }[] }) {
  if (setups.length === 0) {
    return <span className="text-neutral-600 text-[11px]">—</span>
  }
  return (
    <div
      className="flex flex-wrap items-center gap-0.5 min-w-0 max-h-[2.25rem] overflow-hidden content-start"
      data-testid={`setups-${symbol}`}
      title={setups.map((s) => s.label).join(', ')}
    >
      {setups.map((s) => (
        <span
          key={s.type}
          className={`inline-flex rounded border px-1 py-px text-[9px] font-medium leading-tight ${setupTagClass(s.type)}`}
        >
          {s.label}
        </span>
      ))}
    </div>
  )
}

export default function Dashboard() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<FilterMode>('all')
  const [listFilter, setListFilter] = useState<ListFilter>('all')
  const [confidenceFilter, setConfidenceFilter] = useState<ConfidenceFilter>('all')
  const [sort, setSort] = useState<MarketListSort>('volume')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(25)
  const [selectedSetups, setSelectedSetups] = useState<SetupType[]>([])
  const [setupMode, setSetupMode] = useState<SetupMatchMode>('or')
  const [presets, setPresets] = useState<ScannerPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  const pageLimitPref = usePreferencesStore((s) => s.prefs.pageLimit)
  const fetchPreferences = usePreferencesStore((s) => s.fetchPreferences)

  useEffect(() => {
    void fetchPreferences()
  }, [fetchPreferences])

  useEffect(() => {
    setLimit(pageLimitPref)
  }, [pageLimitPref])

  const debouncedSearch = useDebouncedValue(search, 350)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PRESET_KEY)
      if (raw) setPresets(JSON.parse(raw) as ScannerPreset[])
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, filter, listFilter, confidenceFilter, sort, limit, selectedSetups, setupMode])

  const { markets, meta, loading, error, refresh } = useMarketList({
    page,
    limit,
    search: debouncedSearch,
    filter,
    confidence: confidenceFilter,
    sort,
    setup: selectedSetups.length ? selectedSetups : undefined,
    setupMode,
  })

  const watchlistSymbols = useWatchlistStore((s) => s.symbols)
  const isWatched = useWatchlistStore((s) => s.isWatched)
  const displayedMarkets =
    listFilter === 'watchlist' ? markets.filter((m) => isWatched(m.symbol)) : markets

  const highOnPage = displayedMarkets.filter((m) => m.confidenceLevel === 'high').length
  const activeFilterCount =
    (selectedSetups.length > 0 ? 1 : 0) +
    (filter !== 'all' ? 1 : 0) +
    (confidenceFilter !== 'all' ? 1 : 0) +
    (listFilter !== 'all' ? 1 : 0) +
    (search ? 1 : 0)

  const toggleSetup = (type: SetupType) => {
    setSelectedSetups((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    )
  }

  const savePreset = () => {
    if (!presetName.trim() || !selectedSetups.length) return
    const next = [
      ...presets.filter((p) => p.name !== presetName.trim()),
      { name: presetName.trim(), setups: selectedSetups, setupMode },
    ]
    setPresets(next)
    localStorage.setItem(PRESET_KEY, JSON.stringify(next))
    setPresetName('')
  }

  const loadPreset = (preset: ScannerPreset) => {
    setSelectedSetups(preset.setups)
    setSetupMode(preset.setupMode)
  }

  const clearAllFilters = () => {
    setSearch('')
    setFilter('all')
    setListFilter('all')
    setConfidenceFilter('all')
    setSelectedSetups([])
  }

  const showEntryRank = sort === 'entry' && listFilter === 'all'

  const exportCsv = () => {
    const params = new URLSearchParams({
      page: '1',
      limit: '100',
      sort,
      filter,
      confidence: confidenceFilter,
    })
    if (debouncedSearch) params.set('search', debouncedSearch)
    if (selectedSetups.length) {
      params.set('setup', selectedSetups.join(','))
      params.set('setupMode', setupMode)
    }
    window.open(`${BASE_URL}${MARKET_LIST_EXPORT()}?${params}`, '_blank')
  }

  return (
    <PageShell testId="dashboard-root">
      <PageHeader
        eyebrow="Structure scanner"
        title={appMeta.name}
        titleTestId="dashboard-title"
        subtitle={`USDT · ${EXCHANGE_LABELS.mexc} · MTF zones & FVG`}
        aside={
          <>
            <button type="button" onClick={exportCsv} className={btnSecondary} data-testid="export-btn">
              Export
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              className={btnSecondary}
              data-testid="refresh-btn"
              aria-busy={loading}
            >
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </>
        }
      />

      <AlertBanner testId="disclaimer">
        Not financial advice. Verify structure manually before trading.
      </AlertBanner>

      {meta && !loading && (
        <StatGrid testId="stats-bar">
          <StatCard label="Pairs" value={String(meta.total)} />
          <StatCard label="On page" value={String(displayedMarkets.length)} />
          <StatCard label="High conf." value={String(highOnPage)} accent="emerald" />
          <StatCard
            label="Updated"
            value={new Date(meta.updatedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          />
        </StatGrid>
      )}

      <div className={`${panelClass} overflow-hidden`}>
        <div className={`${panelHeaderClass} px-3 py-3 md:px-4 space-y-3`}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="w-full sm:max-w-[14rem] shrink-0">
              <label className="sr-only" htmlFor="market-search">
                Search symbol
              </label>
              <input
                id="market-search"
                type="search"
                name="market-search"
                placeholder="Search symbol…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={inputCompactClass}
                data-testid="market-search"
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 flex-1 min-w-0 border-t border-neutral-800/60 pt-3 sm:border-0 sm:pt-0">
              <ToolbarGroup label="Scope">
                {(['all', 'watchlist'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setListFilter(mode)}
                    className={`${filterChipClass} capitalize ${chipClass(listFilter === mode)}`}
                    data-testid={mode === 'watchlist' ? 'filter-watchlist' : 'filter-all'}
                  >
                    {mode === 'all' ? 'All' : 'Watchlist'}
                  </button>
                ))}
              </ToolbarGroup>

              <span className="hidden md:inline h-4 w-px bg-neutral-800 shrink-0" aria-hidden />

              <ToolbarGroup label="Change">
                {(['all', 'gainers', 'losers'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFilter(mode)}
                    className={`${filterChipClass} capitalize ${chipClass(filter === mode)}`}
                  >
                    {mode}
                  </button>
                ))}
              </ToolbarGroup>

              <span className="hidden md:inline h-4 w-px bg-neutral-800 shrink-0" aria-hidden />

              <ToolbarGroup label="Conf.">
                {(
                  [
                    ['all', 'Any'],
                    ['high', 'High'],
                    ['medium', 'Med'],
                    ['low', 'Low'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setConfidenceFilter(mode)}
                    className={`${filterChipClass} ${chipClass(confidenceFilter === mode)}`}
                  >
                    {label}
                  </button>
                ))}
              </ToolbarGroup>

              <span className="hidden lg:inline h-4 w-px bg-neutral-800 shrink-0" aria-hidden />

              <ToolbarGroup label="Sort">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as MarketListSort)}
                  className={`${inputCompactClass} w-auto min-w-[6.5rem]`}
                  data-testid="market-sort"
                  aria-label="Sort markets"
                >
                  <option value="volume">Volume</option>
                  <option value="entry">Best setup</option>
                  <option value="confidence">Confidence</option>
                  <option value="change">24h change</option>
                  <option value="name">Name</option>
                </select>
              </ToolbarGroup>
            </div>
          </div>

          <div className={disclosureClass} data-testid="setup-filters">
            <button
              type="button"
              onClick={() => setScannerOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs text-neutral-300 hover:bg-neutral-900/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/30 min-h-11"
              aria-expanded={scannerOpen}
            >
              <span className="font-medium">
                Scanner filters
                {(selectedSetups.length > 0 || presets.length > 0) && (
                  <span className="ml-2 text-[10px] text-neutral-500 font-normal tabular-nums">
                    {selectedSetups.length > 0 ? `${selectedSetups.length} setup${selectedSetups.length === 1 ? '' : 's'}` : ''}
                    {selectedSetups.length > 0 && setupMode === 'and' ? ' · AND' : selectedSetups.length > 0 ? ' · OR' : ''}
                  </span>
                )}
              </span>
              <span className="text-neutral-500 text-[10px] uppercase tracking-wide">{scannerOpen ? 'Hide' : 'Show'}</span>
            </button>

            {scannerOpen && (
              <div className="border-t border-neutral-800/80 px-3 py-3 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                  <span className={filterLabelClass}>Setups</span>
                  <div className="flex flex-wrap gap-1 min-w-0 flex-1">
                    {SETUP_TYPES.map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => toggleSetup(type)}
                        className={`${filterChipClass} ${chipClass(selectedSetups.includes(type))}`}
                      >
                        {SETUP_LABELS[type]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className={filterLabelClass}>Match</span>
                  <div className="inline-flex rounded-lg border border-neutral-800 p-0.5 gap-0.5">
                    <button
                      type="button"
                      onClick={() => setSetupMode('or')}
                      className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 min-h-11 sm:min-h-0 sm:py-1 ${setupMode === 'or' ? 'bg-neutral-100 text-neutral-950' : 'text-neutral-500 hover:text-neutral-300'}`}
                    >
                      Any (OR)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupMode('and')}
                      className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 min-h-11 sm:min-h-0 sm:py-1 ${setupMode === 'and' ? 'bg-neutral-100 text-neutral-950' : 'text-neutral-500 hover:text-neutral-300'}`}
                    >
                      All (AND)
                    </button>
                  </div>
                  {selectedSetups.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSetups([])}
                      className="text-[11px] text-neutral-500 hover:text-neutral-300 min-h-11 sm:min-h-0 inline-flex items-center px-1"
                    >
                      Clear setups
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-neutral-800/60">
                  <span className={filterLabelClass}>Presets</span>
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                    <input
                      type="text"
                      name="preset-name"
                      placeholder="Preset name…"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      className={`${inputCompactClass} w-28 shrink-0`}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      onClick={savePreset}
                      disabled={!presetName.trim() || !selectedSetups.length}
                      className={`${btnSecondary} !min-h-9 py-1 px-2.5 text-[11px] disabled:opacity-40`}
                    >
                      Save
                    </button>
                    {presets.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => loadPreset(p)}
                        className="rounded-md border border-violet-800/40 bg-violet-950/20 px-2.5 py-1.5 text-[11px] text-violet-300 hover:bg-violet-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/30 min-h-11 sm:min-h-0 sm:py-1"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {error && (
          <p className="px-5 py-8 text-center text-xs text-red-400" data-testid="error" role="alert">
            {error}
          </p>
        )}

        {loading && !markets.length && <TableSkeleton />}

        {!loading && !error && displayedMarkets.length === 0 && (
          <EmptyState
            testId="empty-state"
            action={
              activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs text-emerald-400 hover:text-emerald-300 min-h-11 inline-flex items-center px-2"
                >
                  Clear filters
                </button>
              ) : undefined
            }
          >
            {listFilter === 'watchlist'
              ? watchlistSymbols.length === 0
                ? 'No symbols in your watchlist — star pairs to track them.'
                : 'No watched pairs on this page — try another page or clear filters.'
              : 'No pairs match your filters.'}
          </EmptyState>
        )}

        {displayedMarkets.length > 0 && (
          <div className="overflow-x-auto -mx-px" data-testid="market-list">
            <table className={dashboardTableClass}>
              <colgroup>
                {showEntryRank && (
                  <>
                    <col className="w-[2.25rem]" />
                    <col className="w-[3rem]" />
                  </>
                )}
                {DASHBOARD_TABLE_COLUMNS.map((col) => (
                  <col key={col.key} className={col.colClass} />
                ))}
              </colgroup>
              <thead className={tableHeadClass}>
                <tr className="border-b border-neutral-800">
                  {showEntryRank && (
                    <>
                      <th
                        className="w-[2.25rem] px-1 py-1 text-left text-[10px] font-medium text-neutral-500 tabular-nums"
                        scope="col"
                      >
                        #
                      </th>
                      <th
                        className="w-[3rem] px-1 py-1 text-right text-[10px] font-medium text-neutral-500 tabular-nums"
                        scope="col"
                        title="Entry quality score (setups + confidence)"
                      >
                        Setup
                      </th>
                    </>
                  )}
                  {DASHBOARD_TABLE_COLUMNS.map((col) => (
                    <th key={col.key} className={dashboardHeaderClass(col)} scope="col">
                      {col.srOnly ? <span className="sr-only">{col.header}</span> : col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={loading ? 'opacity-50 pointer-events-none' : ''}>
                {displayedMarkets.map((m, rowIndex) => {
                  const up = m.priceChangePercent >= 0
                  const entryRank = meta ? (meta.page - 1) * meta.limit + rowIndex + 1 : rowIndex + 1
                  return (
                    <tr key={m.symbol} className={tableRowClass} data-testid={`market-row-${m.symbol}`}>
                      {showEntryRank && (
                        <>
                          <td
                            className="w-[2.25rem] px-1 py-1 text-left tabular-nums text-[11px] text-neutral-400 font-medium"
                            data-testid={`entry-rank-${m.symbol}`}
                          >
                            {entryRank}
                          </td>
                          <td
                            className="w-[3rem] px-1 py-1 text-right tabular-nums text-[11px] text-emerald-400/90 font-medium"
                            data-testid={`entry-score-${m.symbol}`}
                          >
                            {m.entryScore}
                          </td>
                        </>
                      )}
                      <td className={dashboardCellClass(DASHBOARD_TABLE_COLUMNS[0])}>
                        <WatchlistStar symbol={m.symbol} compact />
                      </td>
                      <td className={dashboardCellClass(DASHBOARD_TABLE_COLUMNS[1])}>
                        <Link
                          to={`/market/${m.symbol}`}
                          className="flex items-center gap-1.5 group min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded-md"
                        >
                          <CryptoIcon baseAsset={m.baseAsset} size={18} />
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-neutral-100 group-hover:text-emerald-300 transition-colors">
                              {formatBaseAssetDisplay(m.baseAsset)}
                            </span>
                            <span className="text-[10px] text-neutral-600 ml-1 hidden sm:inline">{m.symbol}</span>
                          </div>
                        </Link>
                      </td>
                      <td className={`${dashboardCellClass(DASHBOARD_TABLE_COLUMNS[2])} text-neutral-100 whitespace-nowrap font-medium`}>
                        ${formatPrice(m.lastPrice)}
                      </td>
                      <td
                        className={`${dashboardCellClass(DASHBOARD_TABLE_COLUMNS[3])} whitespace-nowrap font-medium ${up ? 'text-emerald-400' : 'text-red-400'}`}
                      >
                        {up ? '+' : ''}
                        {m.priceChangePercent.toFixed(2)}%
                      </td>
                      <td className={`${dashboardCellClass(DASHBOARD_TABLE_COLUMNS[4])} text-neutral-500 whitespace-nowrap text-[11px]`}>
                        {trendLabel[m.trend]}
                      </td>
                      <td className={dashboardCellClass(DASHBOARD_TABLE_COLUMNS[5])}>
                        <SetupTags symbol={m.symbol} setups={m.setups} />
                      </td>
                      <td className={dashboardCellClass(DASHBOARD_TABLE_COLUMNS[6])}>
                        <ConfidenceCell
                          symbol={m.symbol}
                          confidence={m.confidence}
                          level={m.confidenceLevel}
                          updatedAt={m.confidenceUpdatedAt}
                        />
                      </td>
                      <td className={`${dashboardCellClass(DASHBOARD_TABLE_COLUMNS[7])} text-neutral-500 whitespace-nowrap text-[11px]`}>
                        {formatVolume(m.quoteVolume)}
                      </td>
                      <td className={dashboardCellClass(DASHBOARD_TABLE_COLUMNS[8])}>
                        <Link
                          to={`/market/${m.symbol}`}
                          className={`${tableActionClass} text-neutral-500 hover:text-emerald-400 hover:bg-neutral-800/50`}
                          data-testid={`view-${m.symbol}`}
                          aria-label={`View ${m.symbol}`}
                        >
                          →
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > 0 && (
          <div className="px-3 py-2 border-t border-neutral-800/80 bg-neutral-900/20">
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={setPage}
              onLimitChange={setLimit}
            />
          </div>
        )}
      </div>
    </PageShell>
  )
}
