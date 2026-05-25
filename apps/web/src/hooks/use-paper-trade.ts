import { useEffect, useRef } from 'react'
import { evaluatePaperTrade, type PaperTradePlan } from '@alertrade/core'
import { useMexcKline } from '@/hooks/use-mexc-kline'
import { usePaperTradesStore } from '@/stores/paper-trades.store'
import type { ChartInterval } from '@/components/market-chart/chart-intervals'

export function usePaperTrade(trade: PaperTradePlan | undefined) {
  const updateTrade = usePaperTradesStore((s) => s.updateTrade)
  const { candle } = useMexcKline(
    trade?.symbol ?? '',
    (trade?.chartInterval ?? '1h') as ChartInterval,
    !!trade && (trade.status === 'pending' || trade.status === 'active'),
  )
  const lastPersisted = useRef<string>('')

  useEffect(() => {
    if (!trade || !candle) return
    if (trade.status !== 'pending' && trade.status !== 'active') return

    const lastPrice = candle.close
    const evaluated = evaluatePaperTrade(trade, lastPrice)
    const key = JSON.stringify({
      status: evaluated.status,
      entries: evaluated.entries.map((e) => [e.index, e.filled]),
    })
    if (key === lastPersisted.current) return
    lastPersisted.current = key
    void updateTrade(evaluated)
  }, [trade, candle, updateTrade])

  return { livePrice: candle?.close ?? null }
}
