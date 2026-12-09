export type EconomicImpact = 'high' | 'medium' | 'low' | 'holiday' | 'unknown'

export type EconomicEvent = {
  title: string
  country: string
  impact: EconomicImpact
  time: number
}

const FOREX_FACTORY_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'
const FMP_BASE = 'https://financialmodelingprep.com/api/v3/economic_calendar'
const FETCH_TIMEOUT_MS = 5_000
const USER_AGENT = 'Alertrade/1.0 (news-guard; +https://github.com/alertrade)'

function normalizeImpact(raw: unknown): EconomicImpact {
  const value = String(raw ?? '').toLowerCase()
  if (value === 'high') return 'high'
  if (value === 'medium') return 'medium'
  if (value === 'low') return 'low'
  if (value === 'holiday') return 'holiday'
  return 'unknown'
}

function toTime(raw: unknown): number {
  const ms = new Date(String(raw ?? '')).getTime()
  return Number.isFinite(ms) ? ms : NaN
}

export function parseForexFactoryEvents(raw: unknown): EconomicEvent[] {
  if (!Array.isArray(raw)) return []
  const events: EconomicEvent[] = []
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue
    const r = row as Record<string, unknown>
    const time = toTime(r.date)
    if (!Number.isFinite(time)) continue
    events.push({
      title: String(r.title ?? ''),
      country: String(r.country ?? ''),
      impact: normalizeImpact(r.impact),
      time,
    })
  }
  return events
}

function parseFmpEvents(raw: unknown): EconomicEvent[] {
  if (!Array.isArray(raw)) return []
  const events: EconomicEvent[] = []
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue
    const r = row as Record<string, unknown>
    const time = toTime(r.date)
    if (!Number.isFinite(time)) continue
    events.push({
      title: String(r.event ?? ''),
      country: String(r.country ?? ''),
      impact: normalizeImpact(r.impact),
      time,
    })
  }
  return events
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function fmpUrl(key: string): string {
  const now = new Date()
  const to = new Date(now.getTime() + 7 * 24 * 3_600_000)
  const fmt = (d: Date) => d.toISOString().slice(0, 10)
  return `${FMP_BASE}?from=${fmt(now)}&to=${fmt(to)}&apikey=${key}`
}

export async function fetchEconomicEvents(): Promise<EconomicEvent[] | null> {
  const primary = await fetchJson(FOREX_FACTORY_URL)
  if (primary !== null) return parseForexFactoryEvents(primary)

  const fmpKey = process.env.FMP_API_KEY
  if (fmpKey) {
    const fallback = await fetchJson(fmpUrl(fmpKey))
    if (fallback !== null) return parseFmpEvents(fallback)
  }

  return null
}
