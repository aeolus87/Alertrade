const raw = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api'

export const BASE_URL = raw.replace(/\/$/, '')

export const SOCKET_SERVER = BASE_URL.replace(/\/api\/?$/, '')

/** Server relay for MEXC live klines (protobuf decoded → JSON). */
export const MARKET_WS = () => `${SOCKET_SERVER.replace(/\/$/, '')}/api/ws/market`

export const HEALTH = () => '/health'

export const MARKET_LIST = () => '/markets/list'
export const MARKET_LIST_EXPORT = () => '/markets/list/export'
export const MARKET_STRUCTURE = (symbol: string) => `/markets/${symbol}/structure`
export const MARKET_TICKER = (symbol: string) => `/markets/${symbol}/ticker`

export const AUTH_REGISTER = () => '/auth/register'
export const AUTH_LOGIN = () => '/auth/login'
export const AUTH_ME = () => '/auth/me'

export const WATCHLIST = () => '/watchlist'
export const WATCHLIST_SYMBOL = (symbol: string) => `/watchlist/${symbol}`

export const PREFERENCES = () => '/preferences'

export const PAPER_TRADES = () => '/paper-trades'
export const PAPER_TRADE = (id: string) => `/paper-trades/${id}`
