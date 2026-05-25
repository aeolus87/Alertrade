import type { Candle } from '@alertrade/core'

type Props = {
  closes: number[]
  width?: number
  height?: number
}

export function MiniSparkline({ closes, width = 280, height = 56 }: Props) {
  if (closes.length < 2) return null

  const min = Math.min(...closes)
  const max = Math.max(...closes)
  const span = max - min || 1
  const pad = 2

  const points = closes
    .map((c, i) => {
      const x = pad + (i / (closes.length - 1)) * (width - pad * 2)
      const y = pad + (1 - (c - min) / span) * (height - pad * 2)
      return `${x},${y}`
    })
    .join(' ')

  const up = closes[closes.length - 1] >= closes[0]
  const stroke = up ? '#34d399' : '#f87171'

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full max-w-xs"
      data-testid="mini-sparkline"
      aria-hidden
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  )
}

export function closesFromCandles(candles: Candle[], max = 48): number[] {
  return candles.slice(-max).map((c) => c.close)
}
