import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { axiosInstance } from '@/utils/axios.instance'
import { AUTH_LOGIN, AUTH_ME, AUTH_REGISTER } from '@/utils/api.routes'

export type User = {
  id: string
  email: string
}

type AuthState = {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string) => Promise<void>
  logout: () => void
  refreshProfile: () => Promise<void>
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isLoading: false,

      login: async (email, password) => {
        set({ isLoading: true })
        try {
          const res = await axiosInstance.post<{ user: User; token: string }>(AUTH_LOGIN(), {
            email,
            password,
          })
          set({ user: res.data.user, token: res.data.token, isLoading: false })
        } catch {
          set({ isLoading: false })
          throw new Error('Login failed')
        }
      },

      register: async (email, password) => {
        set({ isLoading: true })
        try {
          const res = await axiosInstance.post<{ user: User; token: string }>(AUTH_REGISTER(), {
            email,
            password,
          })
          set({ user: res.data.user, token: res.data.token, isLoading: false })
        } catch {
          set({ isLoading: false })
          throw new Error('Registration failed')
        }
      },

      logout: () => set({ user: null, token: null }),

      refreshProfile: async () => {
        const { token } = get()
        if (!token) return
        try {
          const res = await axiosInstance.get<User>(AUTH_ME())
          set({ user: res.data })
        } catch {
          set({ user: null, token: null })
        }
      },
    }),
    {
      name: 'alertrade.auth',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ user: s.user, token: s.token }),
    },
  ),
)
