import { create } from 'zustand'
import { randomUUID } from '@/utils/uuid'
import type { PaperTradePlan } from '@alertrade/core'
import { axiosInstance } from '@/utils/axios.instance'
import { PAPER_TRADE, PAPER_TRADES } from '@/utils/api.routes'
import { useAuthStore } from '@/stores/auth.store'

const STORAGE_KEY = 'alertrade.paper-trades'

function readLocal(): PaperTradePlan[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as PaperTradePlan[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocal(trades: PaperTradePlan[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(trades))
}

type PaperTradesState = {
  trades: PaperTradePlan[]
  loading: boolean
  error: string | null
  source: 'api' | 'local'
  fetchTrades: () => Promise<void>
  getTrade: (id: string) => PaperTradePlan | undefined
  createTrade: (plan: Omit<PaperTradePlan, 'id'>) => Promise<PaperTradePlan>
  updateTrade: (plan: PaperTradePlan) => Promise<void>
  cancelTrade: (id: string) => Promise<void>
}

export const usePaperTradesStore = create<PaperTradesState>((set, get) => ({
  trades: readLocal(),
  loading: false,
  error: null,
  source: useAuthStore.getState().token ? 'api' : 'local',

  getTrade: (id) => get().trades.find((t) => t.id === id),

  fetchTrades: async () => {
    const token = useAuthStore.getState().token
    if (!token) {
      set({ trades: readLocal(), source: 'local', loading: false })
      return
    }

    set({ loading: true })
    try {
      const res = await axiosInstance.get<{ trades: PaperTradePlan[] }>(PAPER_TRADES())
      set({ trades: res.data.trades, source: 'api', loading: false })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503 || status === 401) {
        set({ trades: readLocal(), source: 'local', loading: false })
        return
      }
      set({ loading: false, error: 'Failed to load trades' })
    }
  },

  createTrade: async (plan) => {
    const token = useAuthStore.getState().token
    if (!token) {
      const created = { ...plan, id: randomUUID() }
      const next = [created, ...readLocal()]
      writeLocal(next)
      set({ trades: next, source: 'local' })
      return created
    }

    try {
      const res = await axiosInstance.post<PaperTradePlan>(PAPER_TRADES(), plan)
      set({ trades: [res.data, ...get().trades], source: 'api' })
      return res.data
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503) {
        const created = { ...plan, id: randomUUID() }
        const next = [created, ...readLocal()]
        writeLocal(next)
        set({ trades: next, source: 'local' })
        return created
      }
      throw new Error('Failed to save trade')
    }
  },

  updateTrade: async (plan) => {
    const token = useAuthStore.getState().token
    const next = get().trades.map((t) => (t.id === plan.id ? plan : t))
    set({ trades: next })

    if (!token || get().source === 'local') {
      writeLocal(next)
      return
    }

    try {
      await axiosInstance.patch(PAPER_TRADE(plan.id), {
        status: plan.status,
        entries: plan.entries,
        exitReason: plan.exitReason,
        closedAt: plan.closedAt,
      })
    } catch {
      writeLocal(next)
      set({ source: 'local' })
    }
  },

  cancelTrade: async (id) => {
    const token = useAuthStore.getState().token
    const trade = get().trades.find((t) => t.id === id)
    if (!trade) return

    if (!token || get().source === 'local') {
      const { cancelPaperTrade } = await import('@alertrade/core')
      const cancelled = cancelPaperTrade(trade)
      const next = get().trades.map((t) => (t.id === id ? cancelled : t))
      writeLocal(next)
      set({ trades: next })
      return
    }

    try {
      const res = await axiosInstance.patch<PaperTradePlan>(PAPER_TRADE(id), { cancel: true })
      set({ trades: get().trades.map((t) => (t.id === id ? res.data : t)) })
    } catch {
      const { cancelPaperTrade } = await import('@alertrade/core')
      const cancelled = cancelPaperTrade(trade)
      const next = get().trades.map((t) => (t.id === id ? cancelled : t))
      writeLocal(next)
      set({ trades: next, source: 'local' })
    }
  },
}))
