import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'

const CURRENCIES = ['COP', 'USD', 'EUR', 'MXN', 'ARS', 'CLP', 'PEN']

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useApp()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState('COP')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isLogin = mode === 'login'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!isLogin && password.length < 8) return setError('La contraseña debe tener al menos 8 caracteres')
    setBusy(true)
    try {
      if (isLogin) await login(email, password)
      else await register({ email, password, name, currency })
      nav('/', { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-full flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-canvas px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-brand-600 text-3xl shadow-lg shadow-brand-600/30" aria-hidden>💰</div>
          <h1 className="text-3xl font-extrabold tracking-tight">FinanzApp</h1>
          <p className="mt-1 text-ink-2">Registra tus gastos, controla tu presupuesto y ahorra.</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <h2 className="text-xl font-bold">{isLogin ? 'Inicia sesión' : 'Crea tu cuenta'}</h2>
          {!isLogin && (
            <div>
              <label className="label" htmlFor="name">Nombre</label>
              <input id="name" className="input" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">Correo electrónico</label>
            <input id="email" type="email" className="input" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="password">Contraseña</label>
            <input id="password" type="password" className="input" autoComplete={isLogin ? 'current-password' : 'new-password'} required
              minLength={isLogin ? undefined : 8} value={password} onChange={(e) => setPassword(e.target.value)} />
            {!isLogin && <p className="mt-1 text-xs text-ink-2">Mínimo 8 caracteres.</p>}
          </div>
          {!isLogin && (
            <div>
              <label className="label" htmlFor="currency">Moneda base</label>
              <select id="currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          )}
          {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Un momento…' : isLogin ? 'Entrar' : 'Crear cuenta'}</button>
          <p className="text-center text-sm text-ink-2">
            {isLogin ? '¿No tienes cuenta? ' : '¿Ya tienes cuenta? '}
            <Link className="font-semibold text-brand-700" to={isLogin ? '/registro' : '/login'}>{isLogin ? 'Regístrate' : 'Inicia sesión'}</Link>
          </p>
        </form>
      </div>
    </main>
  )
}
