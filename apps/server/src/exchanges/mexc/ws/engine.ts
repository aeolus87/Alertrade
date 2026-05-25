import type { ChartInterval } from '@alertrade/core'
import { mexcKlineChannel } from '@alertrade/core'
import { decodeMexcWsPayload, type MexcKlineUpdate } from './decode.js'

export const MEXC_WS_URL = 'wss://wbs-api.mexc.com/ws'
export const MEXC_WS_PING_MS = 25_000
export const MEXC_WS_MAX_SUBSCRIPTIONS = 30

export type KlineListener = (update: MexcKlineUpdate) => void

type SubscriptionMeta = {
  symbol: string
  interval: ChartInterval
}

export class MexcWsEngine {
  private ws: WebSocket | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Map<string, Set<KlineListener>>()
  private readonly meta = new Map<string, SubscriptionMeta>()
  private readonly refCount = new Map<string, number>()
  private shuttingDown = false

  subscribe(symbol: string, interval: ChartInterval, listener: KlineListener): () => void {
    const upper = symbol.toUpperCase()
    const channel = mexcKlineChannel(upper, interval)

    if (!this.listeners.has(channel)) {
      this.listeners.set(channel, new Set())
      this.meta.set(channel, { symbol: upper, interval })
    }

    this.listeners.get(channel)!.add(listener)
    const count = (this.refCount.get(channel) ?? 0) + 1
    this.refCount.set(channel, count)

    if (count === 1) {
      this.ensureConnected()
      this.sendSubscribe(channel)
    }

    return () => this.unsubscribe(channel, listener)
  }

  get activeSubscriptionCount(): number {
    return this.refCount.size
  }

  shutdown(): void {
    this.shuttingDown = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.reconnectTimer = null
    this.pingTimer = null
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    this.listeners.clear()
    this.meta.clear()
    this.refCount.clear()
  }

  private unsubscribe(channel: string, listener: KlineListener): void {
    const set = this.listeners.get(channel)
    if (!set) return

    set.delete(listener)
    if (set.size > 0) return

    this.listeners.delete(channel)
    this.meta.delete(channel)
    this.refCount.delete(channel)
    this.sendUnsubscribe(channel)
  }

  private ensureConnected(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return
    if (this.shuttingDown) return

    this.ws = new WebSocket(MEXC_WS_URL)
    this.ws.binaryType = 'arraybuffer'

    this.ws.addEventListener('open', () => {
      this.resubscribeAll()
      this.startPing()
    })

    this.ws.addEventListener('message', (event) => {
      this.handleMessage(event.data)
    })

    this.ws.addEventListener('close', () => {
      this.stopPing()
      this.ws = null
      if (!this.shuttingDown && this.refCount.size > 0) {
        this.scheduleReconnect()
      }
    })

    this.ws.addEventListener('error', () => {
      /* close handler runs reconnect */
    })
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.shuttingDown) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.ensureConnected()
    }, 3_000)
  }

  private startPing(): void {
    this.stopPing()
    this.pingTimer = setInterval(() => {
      this.sendJson({ method: 'PING' })
    }, MEXC_WS_PING_MS)
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.pingTimer = null
  }

  private resubscribeAll(): void {
    for (const channel of this.refCount.keys()) {
      this.sendSubscribe(channel)
    }
  }

  private sendSubscribe(channel: string): void {
    if (this.refCount.size > MEXC_WS_MAX_SUBSCRIPTIONS) {
      throw new Error(`MEXC WS limit: max ${MEXC_WS_MAX_SUBSCRIPTIONS} subscriptions`)
    }
    this.sendJson({ method: 'SUBSCRIPTION', params: [channel] })
  }

  private sendUnsubscribe(channel: string): void {
    this.sendJson({ method: 'UNSUBSCRIPTION', params: [channel] })
  }

  private sendJson(payload: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify(payload))
  }

  private handleMessage(data: unknown): void {
    const update = decodeMexcWsPayload(data)
    if (!update) return

    const channel = mexcKlineChannel(update.symbol, update.interval)
    const set = this.listeners.get(channel)
    if (!set) return

    for (const listener of set) {
      listener(update)
    }
  }
}

let singleton: MexcWsEngine | null = null

export function getMexcWsEngine(): MexcWsEngine {
  if (!singleton) singleton = new MexcWsEngine()
  return singleton
}

export function shutdownMexcWsEngine(): void {
  singleton?.shutdown()
  singleton = null
}

/** Test-only reset. */
export function resetMexcWsEngineForTests(): void {
  shutdownMexcWsEngine()
}
