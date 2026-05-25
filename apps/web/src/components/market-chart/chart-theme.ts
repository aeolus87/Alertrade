import type { CandlestickSeriesPartialOptions, ChartOptions, DeepPartial } from 'lightweight-charts'

export function chartOptions(): DeepPartial<ChartOptions> {
  return {
    layout: {
      background: { color: 'transparent' },
      textColor: '#a3a3a3',
    },
    grid: {
      vertLines: { color: '#262626' },
      horzLines: { color: '#262626' },
    },
    rightPriceScale: {
      borderColor: '#404040',
      scaleMargins: { top: 0.08, bottom: 0.12 },
    },
    timeScale: {
      borderColor: '#404040',
      timeVisible: true,
      secondsVisible: false,
    },
    crosshair: {
      vertLine: { color: '#525252' },
      horzLine: { color: '#525252' },
    },
  }
}

export function candlestickOptions(): CandlestickSeriesPartialOptions {
  return {
    upColor: '#34d399',
    downColor: '#f87171',
    borderUpColor: '#34d399',
    borderDownColor: '#f87171',
    wickUpColor: '#34d399',
    wickDownColor: '#f87171',
  }
}
