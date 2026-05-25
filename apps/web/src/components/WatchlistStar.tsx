import { useWatchlistStore } from '@/stores/watchlist.store'

type Props = {
  symbol: string
  className?: string
  compact?: boolean
}

export function WatchlistStar({ symbol, className = '', compact = false }: Props) {
  const watched = useWatchlistStore((s) => s.isWatched(symbol))
  const toggleSymbol = useWatchlistStore((s) => s.toggleSymbol)

  return (
    <button
      type="button"
      aria-label={watched ? 'Remove from watchlist' : 'Add to watchlist'}
      aria-pressed={watched}
      data-testid={`watchlist-star-${symbol}`}
      className={`inline-flex items-center justify-center rounded-md text-sm leading-none transition-colors hover:bg-neutral-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 touch-manipulation ${compact ? 'h-7 w-7' : 'min-h-11 min-w-11 sm:min-h-8 sm:min-w-8'} ${className}`}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void toggleSymbol(symbol)
      }}
    >
      <span className={watched ? 'text-amber-400' : 'text-neutral-600 hover:text-neutral-400'}>
        {watched ? '★' : '☆'}
      </span>
    </button>
  )
}
