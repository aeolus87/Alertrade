import { useEffect, useRef } from 'react'
import type { ChartInterval } from '@alertrade/core'
import { toTradingViewInterval } from '@alertrade/core'
import { LADDER_CHART_HEIGHT } from './use-ladder-chart'

type Props = {
  symbol: string
  interval: ChartInterval
}

export function TradingViewAdvancedChart({ symbol, interval }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    container.innerHTML = ''
    const widgetHost = document.createElement('div')
    widgetHost.className = 'tradingview-widget-container__widget'
    widgetHost.style.height = `${LADDER_CHART_HEIGHT}px`
    widgetHost.style.width = '100%'

    const script = document.createElement('script')
    script.type = 'text/javascript'
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js'
    script.async = true
    script.textContent = JSON.stringify({
      autosize: true,
      symbol,
      interval: toTradingViewInterval(interval),
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      enable_publishing: false,
      hide_top_toolbar: false,
      hide_legend: false,
      allow_symbol_change: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    })

    const wrapper = document.createElement('div')
    wrapper.className = 'tradingview-widget-container'
    wrapper.style.height = `${LADDER_CHART_HEIGHT}px`
    wrapper.style.width = '100%'
    wrapper.appendChild(widgetHost)
    wrapper.appendChild(script)
    container.appendChild(wrapper)

    return () => {
      container.innerHTML = ''
    }
  }, [symbol, interval])

  return (
    <div
      ref={containerRef}
      className="w-full"
      style={{ height: LADDER_CHART_HEIGHT }}
      data-testid="tradingview-advanced-chart"
    />
  )
}
