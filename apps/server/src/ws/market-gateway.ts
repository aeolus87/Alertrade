import type { WebSocket } from '@fastify/websocket'
import { isChartInterval, type ChartInterval } from '@alertrade/core'
import { getMexcWsEngine, type KlineListener } from '../exchanges/mexc/ws/index.js'

type ClientMessage =
  | { action: 'subscribe'; symbol: string; interval: ChartInterval }
  | { action: 'unsubscribe'; symbol: string; interval: ChartInterval }

type ServerMessage =
  | { type: 'kline'; symbol: string; interval: ChartInterval; candle: unknown; sendTime?: number }
  | { type: 'subscribed'; symbol: string; interval: ChartInterval }
  | { type: 'unsubscribed'; symbol: string; interval: ChartInterval }
  | { type: 'error'; message: string }

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message))
  }
}

function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const msg = raw as Record<string, unknown>
  if (msg.action !== 'subscribe' && msg.action !== 'unsubscribe') return null
  if (typeof msg.symbol !== 'string' || !msg.symbol.trim()) return null
  if (typeof msg.interval !== 'string' || !isChartInterval(msg.interval)) return null
  return {
    action: msg.action,
    symbol: msg.symbol.toUpperCase(),
    interval: msg.interval,
  }
}

export function attachMarketGateway(socket: WebSocket): void {
  const engine = getMexcWsEngine()
  const unsubscribers = new Map<string, () => void>()

  const key = (symbol: string, interval: ChartInterval) => `${symbol}:${interval}`

  socket.on('message', (raw) => {
    let parsed: unknown
    try {
      parsed = JSON.parse(String(raw))
    } catch {
      send(socket, { type: 'error', message: 'Invalid JSON' })
      return
    }

    const msg = parseClientMessage(parsed)
    if (!msg) {
      send(socket, { type: 'error', message: 'Expected { action, symbol, interval }' })
      return
    }

    const id = key(msg.symbol, msg.interval)

    if (msg.action === 'subscribe') {
      if (unsubscribers.has(id)) {
        send(socket, { type: 'subscribed', symbol: msg.symbol, interval: msg.interval })
        return
      }

      try {
        const listener: KlineListener = (update) => {
          send(socket, {
            type: 'kline',
            symbol: update.symbol,
            interval: update.interval,
            candle: update.candle,
            sendTime: update.sendTime,
          })
        }

        const off = engine.subscribe(msg.symbol, msg.interval, listener)
        unsubscribers.set(id, off)
        send(socket, { type: 'subscribed', symbol: msg.symbol, interval: msg.interval })
      } catch (err) {
        send(socket, {
          type: 'error',
          message: err instanceof Error ? err.message : 'Subscribe failed',
        })
      }
      return
    }

    const off = unsubscribers.get(id)
    if (off) {
      off()
      unsubscribers.delete(id)
    }
    send(socket, { type: 'unsubscribed', symbol: msg.symbol, interval: msg.interval })
  })

  socket.on('close', () => {
    for (const off of unsubscribers.values()) off()
    unsubscribers.clear()
  })
}
