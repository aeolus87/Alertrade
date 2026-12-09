import { NavLink, Outlet } from 'react-router-dom'
import { useEffect } from 'react'
import { useAuthStore } from '@/stores/auth.store'
import { useWatchlistStore } from '@/stores/watchlist.store'
import { usePreferencesStore } from '@/stores/preferences.store'
import { navLinkClass } from '@/utils/ui-classes'

export default function AppLayout() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const fetchWatchlist = useWatchlistStore((s) => s.fetchWatchlist)
  const mergeLocalOnLogin = useWatchlistStore((s) => s.mergeLocalOnLogin)
  const mongoUnavailable = useWatchlistStore((s) => s.mongoUnavailable)
  const syncPrefsOnLogin = usePreferencesStore((s) => s.syncLocalOnLogin)
  const fetchPreferences = usePreferencesStore((s) => s.fetchPreferences)

  useEffect(() => {
    if (user) {
      void mergeLocalOnLogin()
      void syncPrefsOnLogin()
    } else {
      void fetchWatchlist()
      void fetchPreferences()
    }
  }, [user, fetchWatchlist, mergeLocalOnLogin, syncPrefsOnLogin, fetchPreferences])

  const emailDisplay = user?.email
    ? user.email.length > 20
      ? `${user.email.slice(0, 18)}…`
      : user.email
    : null

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="sticky top-0 z-30 border-b border-neutral-800/80 bg-neutral-950/95 backdrop-blur-md supports-[backdrop-filter]:bg-neutral-950/80">
        <div className="mx-auto max-w-7xl px-3 md:px-6 h-14 flex items-center gap-2 md:gap-4">
          <NavLink
            to="/"
            className="text-sm font-semibold tracking-tight text-neutral-50 shrink-0 pr-3 md:pr-4 border-r border-neutral-800/80 hover:text-emerald-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded-md"
          >
            Alertrade
          </NavLink>
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => navLinkClass(isActive)}>
              Markets
            </NavLink>
            <NavLink to="/ladder" className={({ isActive }) => navLinkClass(isActive)}>
              Ladder
            </NavLink>
            <NavLink to="/trades" className={({ isActive }) => navLinkClass(isActive)}>
              Trades
            </NavLink>
            <NavLink to="/backtests" className={({ isActive }) => navLinkClass(isActive)}>
              Backtests
            </NavLink>
            <NavLink to="/bots" className={({ isActive }) => navLinkClass(isActive)}>
              Bots
            </NavLink>
            <NavLink to="/settings" className={({ isActive }) => navLinkClass(isActive)}>
              Settings
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <span
                  className="text-[10px] text-neutral-500 hidden sm:inline tabular-nums"
                  data-testid="user-email"
                >
                  {emailDisplay}
                </span>
                <button
                  type="button"
                  onClick={() => logout()}
                  className={navLinkClass(false)}
                  data-testid="logout-btn"
                  aria-label="Log out"
                >
                  Logout
                </button>
              </>
            ) : (
              <NavLink
                to="/login"
                className={({ isActive }) => navLinkClass(isActive)}
                data-testid="account-link"
              >
                Account
              </NavLink>
            )}
          </div>
        </div>
        {mongoUnavailable && user && (
          <p
            className="text-center text-[10px] text-amber-300/90 bg-amber-950/25 border-t border-amber-900/40 py-1.5"
            data-testid="mongo-banner"
            role="status"
          >
            Account sync requires MongoDB — watchlist, settings, and trades use local storage
          </p>
        )}
      </header>
      <Outlet />
    </div>
  )
}
