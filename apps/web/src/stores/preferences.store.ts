import { create } from 'zustand'
import {
  DEFAULT_USER_PREFERENCES,
  mergeUserPreferences,
  type UserPreferences,
} from '@alertrade/core'
import { axiosInstance } from '@/utils/axios.instance'
import { PREFERENCES } from '@/utils/api.routes'
import { useAuthStore } from '@/stores/auth.store'

const STORAGE_KEY = 'alertrade.prefs'

function readLocal(): UserPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_USER_PREFERENCES
    return mergeUserPreferences(JSON.parse(raw) as Partial<UserPreferences>)
  } catch {
    return DEFAULT_USER_PREFERENCES
  }
}

function writeLocal(prefs: UserPreferences) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
}

function isDefaultOnly(prefs: UserPreferences): boolean {
  return JSON.stringify(prefs) === JSON.stringify(DEFAULT_USER_PREFERENCES)
}

type PreferencesState = {
  prefs: UserPreferences
  loading: boolean
  error: string | null
  source: 'api' | 'local'
  fetchPreferences: () => Promise<void>
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>
  syncLocalOnLogin: () => Promise<void>
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  prefs: readLocal(),
  loading: false,
  error: null,
  source: 'local' as 'api' | 'local',

  fetchPreferences: async () => {
    const token = useAuthStore.getState().token
    if (!token) {
      set({ prefs: readLocal(), source: 'local', loading: false })
      return
    }

    set({ loading: true, error: null })
    try {
      const res = await axiosInstance.get<UserPreferences>(PREFERENCES())
      set({ prefs: mergeUserPreferences(res.data), source: 'api', loading: false })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503 || status === 401) {
        set({ prefs: readLocal(), source: 'local', loading: false })
        return
      }
      set({ loading: false, error: 'Failed to load preferences' })
    }
  },

  syncLocalOnLogin: async () => {
    const token = useAuthStore.getState().token
    if (!token) return

    const local = readLocal()
    set({ loading: true })
    try {
      const res = await axiosInstance.get<UserPreferences>(PREFERENCES())
      const server = mergeUserPreferences(res.data)
      if (!isDefaultOnly(local) && isDefaultOnly(server)) {
        const merged = mergeUserPreferences({ ...server, ...local })
        const updated = await axiosInstance.patch<UserPreferences>(PREFERENCES(), local)
        set({ prefs: mergeUserPreferences(updated.data), source: 'api', loading: false })
        localStorage.removeItem(STORAGE_KEY)
        return
      }
      set({ prefs: server, source: 'api', loading: false })
    } catch {
      set({ prefs: local, source: 'local', loading: false })
    }
  },

  updatePreferences: async (patch) => {
    const next = mergeUserPreferences({ ...get().prefs, ...patch })
    set({ prefs: next })

    const token = useAuthStore.getState().token
    if (!token) {
      writeLocal(next)
      set({ source: 'local' })
      return
    }

    try {
      const res = await axiosInstance.patch<UserPreferences>(PREFERENCES(), patch)
      set({ prefs: mergeUserPreferences(res.data), source: 'api' })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 503) {
        writeLocal(next)
        set({ source: 'local' })
        return
      }
      set({ prefs: get().prefs })
      set({ error: 'Failed to save preferences' })
    }
  },
}))
