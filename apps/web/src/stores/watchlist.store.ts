import { create } from 'zustand'
import { axiosInstance } from '@/utils/axios.instance'
import { WATCHLIST, WATCHLIST_SYMBOL } from '@/utils/api.routes'
import { useAuthStore } from '@/stores/auth.store'

const STORAGE_KEY = 'alertrade.watchlist'

function readLocal(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as string[]
    return Array.isArray(parsed) ? parsed.map((s) => s.toUpperCase()) : []
  } catch {
    return []
  }
}

function writeLocal(symbols: string[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(symbols))
}

function clearLocal() {
  localStorage.removeItem(STORAGE_KEY)
}

type WatchlistState = {
  symbols: string[]
  loading: boolean
  error: string | null
  source: 'api' | 'local'
  mongoUnavailable: boolean
  fetchWatchlist: () => Promise<void>
  toggleSymbol: (symbol: string) => Promise<void>
  isWatched: (symbol: string) => boolean
  mergeLocalOnLogin: () => Promise<void>
}

export const useWatchlistStore = create<WatchlistState>((set, get) => ({
  symbols: readLocal(),
  loading: false,
  error: null,
  source: 'local' as 'api' | 'local',
  mongoUnavailable: false,

  isWatched: (symbol) => get().symbols.includes(symbol.toUpperCase()),

  fetchWatchlist: async () => {
    const token = useAuthStore.getState().token
    if (!token) {
      const local = readLocal()
      set({ symbols: local, source: 'local', loading: false, error: null, mongoUnavailable: false })
      return
    }

    set({ loading: true, error: null })
    try {
      const res = await axiosInstance.get<{ symbols: string[] }>(WATCHLIST())
      set({
        symbols: res.data.symbols.map((s) => s.toUpperCase()),
        source: 'api',
        loading: false,
        mongoUnavailable: false,
      })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503) {
        const local = readLocal()
        set({
          symbols: local,
          source: 'local',
          loading: false,
          mongoUnavailable: true,
          error: null,
        })
        return
      }
      if (status === 401) {
        const local = readLocal()
        set({ symbols: local, source: 'local', loading: false, error: null })
        return
      }
      set({ loading: false, error: 'Failed to load watchlist' })
    }
  },

  mergeLocalOnLogin: async () => {
    const token = useAuthStore.getState().token
    if (!token) return

    const local = readLocal()
    if (local.length === 0) {
      await get().fetchWatchlist()
      return
    }

    set({ loading: true })
    try {
      const res = await axiosInstance.get<{ symbols: string[] }>(WATCHLIST())
      const server = res.data.symbols.map((s) => s.toUpperCase())
      const merged = [...new Set([...server, ...local])]
      for (const sym of local) {
        if (!server.includes(sym)) {
          await axiosInstance.post<{ symbols: string[] }>(WATCHLIST_SYMBOL(sym))
        }
      }
      clearLocal()
      set({ symbols: merged, source: 'api', loading: false, mongoUnavailable: false })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503) {
        set({ source: 'local', loading: false, mongoUnavailable: true })
        return
      }
      set({ loading: false, error: 'Failed to sync watchlist' })
    }
  },

  toggleSymbol: async (symbol) => {
    const upper = symbol.toUpperCase()
    const { symbols, source } = get()
    const watched = symbols.includes(upper)
    const next = watched ? symbols.filter((s) => s !== upper) : [...symbols, upper]

    const token = useAuthStore.getState().token
    if (!token || source === 'local') {
      writeLocal(next)
      set({ symbols: next, source: 'local' })
      return
    }

    set({ symbols: next })
    try {
      if (watched) {
        const res = await axiosInstance.delete<{ symbols: string[] }>(WATCHLIST_SYMBOL(upper))
        set({ symbols: res.data.symbols.map((s) => s.toUpperCase()) })
      } else {
        const res = await axiosInstance.post<{ symbols: string[] }>(WATCHLIST_SYMBOL(upper))
        set({ symbols: res.data.symbols.map((s) => s.toUpperCase()) })
      }
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503) {
        writeLocal(next)
        set({ symbols: next, source: 'local', mongoUnavailable: true })
        return
      }
      set({ symbols })
      set({ error: 'Failed to update watchlist' })
    }
  },
}))
