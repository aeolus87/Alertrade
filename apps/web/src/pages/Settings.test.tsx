import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Settings from '@/pages/Settings'
import { usePreferencesStore } from '@/stores/preferences.store'
import { DEFAULT_USER_PREFERENCES } from '@alertrade/core'

vi.mock('@/utils/axios.instance', () => ({
  axiosInstance: { get: vi.fn(), patch: vi.fn() },
}))

vi.mock('@/stores/auth.store', () => ({
  useAuthStore: { getState: () => ({ token: null }) },
}))

describe('Settings page', () => {
  beforeEach(() => {
    localStorage.clear()
    usePreferencesStore.setState({
      prefs: DEFAULT_USER_PREFERENCES,
      loading: false,
      error: null,
      source: 'local',
    })
  })

  afterEach(() => cleanup())

  it('renders settings sections', () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('settings-page')).toBeTruthy()
    expect(screen.getByTestId('pref-chart-interval')).toBeTruthy()
    expect(screen.getByTestId('pref-page-limit-25')).toBeTruthy()
    expect(screen.getByTestId('pref-ladder-entries-3')).toBeTruthy()
  })
})
