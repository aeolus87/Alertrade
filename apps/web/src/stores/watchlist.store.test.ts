import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/axios.instance', () => ({
  axiosInstance: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('@/stores/auth.store', () => ({
  useAuthStore: {
    getState: () => ({ token: null }),
  },
}))

import { useWatchlistStore } from './watchlist.store'

describe('watchlist store', () => {
  beforeEach(() => {
    localStorage.clear()
    useWatchlistStore.setState({
      symbols: [],
      loading: false,
      error: null,
      source: 'local',
      mongoUnavailable: false,
    })
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('persists toggles to localStorage when logged out', async () => {
    await useWatchlistStore.getState().toggleSymbol('BTCUSDT')
    expect(useWatchlistStore.getState().symbols).toEqual(['BTCUSDT'])
    expect(useWatchlistStore.getState().isWatched('BTCUSDT')).toBe(true)
    expect(JSON.parse(localStorage.getItem('alertrade.watchlist')!)).toEqual(['BTCUSDT'])

    await useWatchlistStore.getState().toggleSymbol('BTCUSDT')
    expect(useWatchlistStore.getState().symbols).toEqual([])
  })

  it('loads from localStorage on fetch when logged out', async () => {
    localStorage.setItem('alertrade.watchlist', JSON.stringify(['ETHUSDT']))
    await useWatchlistStore.getState().fetchWatchlist()
    expect(useWatchlistStore.getState().symbols).toEqual(['ETHUSDT'])
    expect(useWatchlistStore.getState().source).toBe('local')
  })
})
