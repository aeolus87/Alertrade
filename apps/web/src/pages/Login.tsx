import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Panel } from '@/components/ui/page'
import { useAuthStore } from '@/stores/auth.store'
import { btnPrimary, btnSecondary, inputClass } from '@/utils/ui-classes'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isRegister, setIsRegister] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { login, register, isLoading, user, logout } = useAuthStore()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      if (isRegister) await register(email, password)
      else await login(email, password)
      navigate('/')
    } catch {
      setError(isRegister ? 'Registration failed — is MongoDB running?' : 'Login failed')
    }
  }

  if (user) {
    return (
      <div className="flex items-center justify-center py-16 px-4">
        <Panel className="w-full max-w-sm">
          <h1 className="text-lg font-semibold mb-1">Signed in</h1>
          <p className="text-neutral-400 text-xs mb-4">{user.email}</p>
          <div className="flex gap-2">
            <Link to="/" className={btnPrimary}>
              Dashboard
            </Link>
            <button type="button" onClick={() => logout()} className={btnSecondary}>
              Log out
            </button>
          </div>
        </Panel>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-center py-16 px-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm"
        data-testid="login-form"
      >
        <Panel>
          <Link to="/" className="text-xs text-neutral-500 hover:text-neutral-300">
            ← Markets
          </Link>
          <h1 className="text-lg font-semibold mt-2 mb-0.5">
            {isRegister ? 'Create account' : 'Sign in'}
          </h1>
          <p className="text-xs text-neutral-500 mb-4">Watchlist & preferences require MongoDB</p>

          {error && <p className="text-xs text-red-400 mb-3">{error}</p>}

          <label className="block text-[10px] uppercase tracking-wide text-neutral-500 mb-1">Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${inputClass} mb-3`}
          />

          <label className="block text-[10px] uppercase tracking-wide text-neutral-500 mb-1">Password</label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} mb-4`}
          />

          <button type="submit" disabled={isLoading} className={`w-full ${btnPrimary} py-2`}>
            {isLoading ? '…' : isRegister ? 'Register' : 'Sign in'}
          </button>

          <button
            type="button"
            onClick={() => setIsRegister((v) => !v)}
            className="w-full mt-2 text-xs text-neutral-400 hover:text-neutral-200"
          >
            {isRegister ? 'Already have an account? Sign in' : 'Need an account? Register'}
          </button>
        </Panel>
      </form>
    </div>
  )
}
