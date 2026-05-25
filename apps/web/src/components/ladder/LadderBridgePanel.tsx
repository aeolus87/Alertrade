import { fmtLadderPrice } from '@/pages/ladder-format'
import type { LadderBridgePayload } from '@alertrade/core'
import { helpsFillLadderEntries, isTradeWithTrend, type StrategyMode } from '@alertrade/core'
import { trendLabel } from '@/utils/market-ui'

type Props = {
  bridge: LadderBridgePayload
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  mode: StrategyMode
  warnings: string[]
}

function barPct(value: number, low: number, span: number): string {
  return `${((value - low) / span) * 100}%`
}

export function LadderBridgePanel({
  bridge,
  rangeStart,
  rangeEnd,
  stopLoss,
  mode,
  warnings,
}: Props) {
  const rangeLo = Math.min(rangeStart, rangeEnd)
  const rangeHi = Math.max(rangeStart, rangeEnd)
  const low = Math.min(rangeLo, bridge.lastPrice, stopLoss)
  const high = Math.max(rangeHi, bridge.lastPrice, stopLoss)
  const span = high - low || 1

  return (
    <section
      className="rounded-lg border border-sky-800/40 bg-sky-950/20 p-3 md:p-4 space-y-3"
      data-testid="ladder-bridge-panel"
    >
      <div>
        <p className="text-[10px] uppercase tracking-wide text-sky-400/80">Linked from chart</p>
        <h2 className="text-base font-semibold mt-0.5">
          {bridge.symbol.replace('USDT', '')}
          <span className="text-neutral-500 text-xs font-normal ml-1">/ USDT</span>
        </h2>
        <p className="text-xs text-neutral-400 mt-0.5">
          ${fmtLadderPrice(bridge.lastPrice)} · {bridge.changePct >= 0 ? '+' : ''}
          {bridge.changePct.toFixed(2)}% · {bridge.confidence}% confidence
        </p>
      </div>

      <div>
        <p className="text-[10px] uppercase tracking-wide text-neutral-500 mb-1.5">Price vs entry range</p>
        <div className="relative h-7 rounded-md bg-neutral-900 border border-neutral-800 overflow-hidden">
          <div
            className="absolute top-0 bottom-0 bg-sky-500/25 border-x border-sky-500/50"
            style={{
              left: barPct(rangeLo, low, span),
              width: `${((rangeHi - rangeLo) / span) * 100}%`,
            }}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-white z-10"
            style={{ left: barPct(bridge.lastPrice, low, span) }}
            title="Current price"
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-red-500/80 z-10"
            style={{ left: barPct(stopLoss, low, span) }}
            title="Stop loss"
          />
        </div>
        <div className="flex justify-between text-[10px] text-neutral-500 mt-1 tabular-nums">
          <span>${fmtLadderPrice(rangeLo)}</span>
          <span className="text-neutral-300">Now ${fmtLadderPrice(bridge.lastPrice)}</span>
          <span>${fmtLadderPrice(rangeHi)}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {(['1d', '4h', '1h'] as const).map((tf) => {
          const trend = bridge.trends[tf]
          const helpsFill = tf === '1h' && helpsFillLadderEntries(mode, trend)
          const aligned = tf !== '1h' ? isTradeWithTrend(mode, trend) : null
          const style = helpsFill
            ? 'border-sky-700/50 text-sky-300 bg-sky-950/30'
            : aligned === true
              ? 'border-emerald-700/50 text-emerald-300 bg-emerald-950/30'
              : aligned === false
                ? 'border-red-700/50 text-red-300 bg-red-950/30'
                : 'border-neutral-700 text-neutral-400'
          const suffix = helpsFill ? ' ↗ fills' : aligned === true ? ' ✓' : aligned === false ? ' ✗' : ''
          return (
            <span key={tf} className={`rounded-md border px-2 py-0.5 ${style}`}>
              {tf.toUpperCase()} {trendLabel[trend]}
              {suffix}
            </span>
          )
        })}
      </div>

      {(bridge.structureWarnings.length > 0 || warnings.length > 0) && (
        <ul className="space-y-1 text-xs text-amber-300/90">
          {[...bridge.structureWarnings, ...warnings].map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
