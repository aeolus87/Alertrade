import { describe, it, expect, vi, beforeEach } from 'vitest'
import { usePreferencesStore } from './preferences.store'
import { DEFAULT_USER_PREFERENCES } from '@alertrade/core'

vi.mock('@/utils/axios.instance', () => ({
  axiosInstance: { get: vi.fn(), patch: vi.fn() },
}))

vi.mock('@/stores/auth.store', () => ({
  useAuthStore: { getState: () => ({ token: null }) },
}))

describe('preferences store', () => {
  beforeEach(() => {
    localStorage.clear()
    usePreferencesStore.setState({
      prefs: DEFAULT_USER_PREFERENCES,
      loading: false,
      error: null,
      source: 'local',
    })
  })

  it('persists updates locally when logged out', async () => {
    await usePreferencesStore.getState().updatePreferences({ pageLimit: 50 })
    expect(usePreferencesStore.getState().prefs.pageLimit).toBe(50)
    const stored = JSON.parse(localStorage.getItem('alertrade.prefs')!)
    expect(stored.pageLimit).toBe(50)
  })
})
