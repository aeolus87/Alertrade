const ICON_CDN =
  'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@0.18.1/128/color'

export function cryptoIconUrl(baseAsset: string): string {
  return `${ICON_CDN}/${baseAsset.toLowerCase()}.png`
}

export function baseAssetFromSymbol(symbol: string): string {
  return symbol.endsWith('USDT') ? symbol.slice(0, -4) : symbol
}
