import { useEffect, useRef, useState } from 'react'
import type { Candle, ChartInterval } from '@alertrade/core'
import { MARKET_WS } from '@/utils/api.routes'

export type LiveKlineState = {
  candle: Candle | null
  connected: boolean
  error: string | null
}

type ServerMessage =
  | { type: 'kline'; symbol: string; interval: ChartInterval; candle: Candle }
  | { type: 'subscribed'; symbol: string; interval: ChartInterval }
  | { type: 'error'; message: string }

function wsBaseUrl(): string {
  const url = MARKET_WS()
  if (url.startsWith('ws')) return url
  if (url.startsWith('https://')) return `wss://${url.slice('https://'.length)}`
  if (url.startsWith('http://')) return `ws://${url.slice('http://'.length)}`
  return url
}

/** Live kline tail via server MEXC WS relay (JSON). */
export function useMexcKline(symbol: string, interval: ChartInterval, enabled = true): LiveKlineState {
  const [candle, setCandle] = useState<Candle | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    if (!enabled || !symbol) return

    setCandle(null)
    setConnected(false)
    setError(null)

    let cancelled = false
    const upper = symbol.toUpperCase()
    const ws = new WebSocket(wsBaseUrl())
    wsRef.current = ws

    ws.onopen = () => {
      if (cancelled) {
        ws.close()
        return
      }
      setConnected(true)
      setError(null)
      ws.send(JSON.stringify({ action: 'subscribe', symbol: upper, interval }))
    }

    ws.onmessage = (event) => {
      if (cancelled) return
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage
        if (msg.type === 'kline' && msg.symbol === upper && msg.interval === interval) {
          setCandle(msg.candle)
        }
        if (msg.type === 'error') setError(msg.message)
      } catch {
        /* ignore */
      }
    }

    ws.onerror = () => {
      if (!cancelled) setError('WebSocket error')
    }
    ws.onclose = () => {
      if (!cancelled) setConnected(false)
    }

    return () => {
      cancelled = true
      ws.onopen = null
      ws.onmessage = null
      ws.onerror = null
      ws.onclose = null
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action: 'unsubscribe', symbol: upper, interval }))
        ws.close()
      } else if (ws.readyState === WebSocket.CONNECTING) {
        ws.onopen = () => ws.close()
      }
      wsRef.current = null
    }
  }, [symbol, interval, enabled])

  return { candle, connected, error }
}
