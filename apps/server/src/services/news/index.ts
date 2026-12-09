import type { NewsRiskLevel } from '@alertrade/core'
import { fetchEconomicEvents, type EconomicEvent } from './calendar.js'

export type NewsRiskResult = {
  level: NewsRiskLevel
  available: boolean
  nextHighImpact: { title: string; country: string; time: number } | null
}

const HIGH_WINDOW_MS = 2 * 3_600_000
const ELEVATED_WINDOW_MS = 12 * 3_600_000
const CACHE_TTL_MS = 30 * 60 * 1000

const UNAVAILABLE: NewsRiskResult = { level: 'none', available: false, nextHighImpact: null }

export function computeNewsRisk(events: EconomicEvent[], nowMs: number): NewsRiskResult {
  const upcomingHigh = events
    .filter((e) => e.impact === 'high' && e.time >= nowMs)
    .sort((a, b) => a.time - b.time)

  const next = upcomingHigh[0] ?? null
  if (!next) return { level: 'none', available: true, nextHighImpact: null }

  const delta = next.time - nowMs
  let level: NewsRiskLevel = 'none'
  if (delta <= HIGH_WINDOW_MS) level = 'high'
  else if (delta <= ELEVATED_WINDOW_MS) level = 'elevated'

  return {
    level,
    available: true,
    nextHighImpact: { title: next.title, country: next.country, time: next.time },
  }
}

let eventsCache: { events: EconomicEvent[] | null; expiresAt: number } | null = null
let inflight: Promise<EconomicEvent[] | null> | null = null

export async function getNewsRisk(nowMs = Date.now()): Promise<NewsRiskResult> {
  if (!eventsCache || eventsCache.expiresAt <= nowMs) {
    if (!inflight) {
      inflight = fetchEconomicEvents().finally(() => {
        inflight = null
      })
    }
    const events = await inflight
    eventsCache = { events, expiresAt: nowMs + CACHE_TTL_MS }
  }

  const events = eventsCache.events
  if (events === null) return UNAVAILABLE
  return computeNewsRisk(events, nowMs)
}

export function clearNewsCache(): void {
  eventsCache = null
  inflight = null
}
