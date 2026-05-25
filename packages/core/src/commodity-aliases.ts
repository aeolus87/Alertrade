/** MEXC spot commodity tokens — futures uses SILVER(XAG) but spot lists KAG instead. */
const SEARCH_ALIASES: Record<string, string[]> = {
  xag: ['kag'],
  silver: ['kag'],
  xaut: ['gold(xaut)'],
  paxg: ['gold(paxg)'],
  gold: ['gold(xaut)', 'gold(paxg)'],
}

const DISPLAY_NAMES: Record<string, string> = {
  KAG: 'Silver (KAG)',
  'GOLD(XAUT)': 'Gold (XAUT)',
  'GOLD(PAXG)': 'Gold (PAXG)',
}

export function formatBaseAssetDisplay(baseAsset: string): string {
  return DISPLAY_NAMES[baseAsset] ?? baseAsset
}

export function marketMatchesSearch(symbol: string, baseAsset: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true

  const hay = `${symbol} ${baseAsset}`.toLowerCase()
  if (hay.includes(q)) return true

  const patterns = SEARCH_ALIASES[q]
  if (patterns?.some((p) => hay.includes(p))) return true

  for (const [alias, pats] of Object.entries(SEARCH_ALIASES)) {
    if ((alias.startsWith(q) || q.startsWith(alias)) && pats.some((p) => hay.includes(p))) {
      return true
    }
  }

  return false
}
