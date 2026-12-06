// Estado global: sesión, perfil, categorías, mes seleccionado y una "versión" de datos
// que se incrementa tras cada cambio para que las pantallas vuelvan a cargar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Category, User } from '../../shared/types'
import { api, setUnauthorizedHandler, tokenStore } from '../lib/api'

interface Period { year: number; month: number }

interface AppState {
  user: User | null
  loading: boolean
  categories: Category[]
  categoryById: Map<string, Category>
  period: Period
  setPeriod: (p: Period) => void
  version: number
  refresh: () => void
  login: (email: string, password: string) => Promise<void>
  register: (data: { email: string; password: string; name: string; currency: string }) => Promise<void>
  logout: () => void
  setUser: (u: User) => void
  reloadCategories: () => Promise<void>
  quickAdd: { open: boolean; kind: 'expense' | 'income' }
  openQuickAdd: (kind?: 'expense' | 'income') => void
  closeQuickAdd: () => void
}

const Ctx = createContext<AppState | null>(null)

const now = new Date()

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(!!tokenStore.get())
  const [categories, setCategories] = useState<Category[]>([])
  const [period, setPeriod] = useState<Period>({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const [version, setVersion] = useState(0)
  const [quickAdd, setQuickAdd] = useState<AppState['quickAdd']>({ open: false, kind: 'expense' })

  const logout = useCallback(() => {
    tokenStore.clear()
    setUser(null)
    setCategories([])
  }, [])

  useEffect(() => setUnauthorizedHandler(logout), [logout])

  const reloadCategories = useCallback(async () => setCategories(await api.categories()), [])

  // Restaurar sesión
  useEffect(() => {
    if (!tokenStore.get()) return
    Promise.all([api.me(), api.categories()])
      .then(([u, c]) => { setUser(u); setCategories(c) })
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const { token, user } = await api.login({ email, password })
    tokenStore.set(token)
    setUser(user)
    setCategories(await api.categories())
  }, [])

  const register = useCallback(async (data: { email: string; password: string; name: string; currency: string }) => {
    const { token, user } = await api.register(data)
    tokenStore.set(token)
    setUser(user)
    setCategories(await api.categories())
  }, [])

  const value = useMemo<AppState>(() => ({
    user, loading, categories,
    categoryById: new Map(categories.map((c) => [c.id, c])),
    period, setPeriod, version,
    refresh: () => setVersion((v) => v + 1),
    login, register, logout, setUser, reloadCategories,
    quickAdd,
    openQuickAdd: (kind = 'expense') => setQuickAdd({ open: true, kind }),
    closeQuickAdd: () => setQuickAdd((q) => ({ ...q, open: false })),
  }), [user, loading, categories, period, version, login, register, logout, reloadCategories, quickAdd])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useApp debe usarse dentro de <AppProvider>')
  return ctx
}

/** Carga datos asíncronos y los recarga cuando cambian las dependencias o la versión global. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const { version } = useApp()
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    fn()
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e: Error) => alive && setState((s) => ({ ...s, error: e.message, loading: false })))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version])
  return state
}
