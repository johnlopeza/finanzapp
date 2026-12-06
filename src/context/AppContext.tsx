// Estado global: sesión, perfil, categorías, mes seleccionado y una "versión" de datos
// que se incrementa tras cada cambio para que las pantallas vuelvan a cargar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Category, SharePerson, SharesInfo, User } from '../../shared/types'
import { api, ledgerStore, setForbiddenLedgerHandler, setUnauthorizedHandler, tokenStore } from '../lib/api'

interface Period { year: number; month: number }

interface AppState {
  user: User | null
  loading: boolean
  /** Finanzas activas: null = propias; si no, la persona dueña de las finanzas compartidas. */
  ledger: SharePerson | null
  /** Moneda de las finanzas activas. */
  currency: string
  shares: SharesInfo
  setShares: (s: SharesInfo) => void
  switchLedger: (ownerId: string | null) => Promise<void>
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
  const [shares, setShares] = useState<SharesInfo>({ members: [], sharedWithMe: [] })
  const [ledgerId, setLedgerId] = useState<string | null>(ledgerStore.get())

  const logout = useCallback(() => {
    tokenStore.clear()
    ledgerStore.set(null)
    setLedgerId(null)
    setUser(null)
    setCategories([])
    setShares({ members: [], sharedWithMe: [] })
  }, [])

  useEffect(() => setUnauthorizedHandler(logout), [logout])

  const switchLedger = useCallback(async (ownerId: string | null) => {
    ledgerStore.set(ownerId)
    setLedgerId(ownerId)
    setCategories(await api.categories())
    setVersion((v) => v + 1)
  }, [])

  // Si pierdo el acceso a unas finanzas compartidas, vuelvo a las mías.
  useEffect(() => setForbiddenLedgerHandler(() => {
    switchLedger(null).catch(() => {})
    api.shares().then(setShares).catch(() => {})
  }), [switchLedger])

  /** Carga categorías y compartidos; si las finanzas guardadas ya no están compartidas, vuelve a las propias. */
  const loadSession = useCallback(async () => {
    const s = await api.shares()
    setShares(s)
    const saved = ledgerStore.get()
    if (saved && !s.sharedWithMe.some((p) => p.id === saved)) {
      ledgerStore.set(null)
      setLedgerId(null)
    }
    setCategories(await api.categories())
  }, [])

  const reloadCategories = useCallback(async () => setCategories(await api.categories()), [])

  // Restaurar sesión
  useEffect(() => {
    if (!tokenStore.get()) return
    Promise.all([api.me(), loadSession()])
      .then(([u]) => setUser(u))
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const { token, user } = await api.login({ email, password })
    tokenStore.set(token)
    ledgerStore.set(null)
    setLedgerId(null)
    await loadSession()
    setUser(user)
  }, [loadSession])

  const register = useCallback(async (data: { email: string; password: string; name: string; currency: string }) => {
    const { token, user } = await api.register(data)
    tokenStore.set(token)
    ledgerStore.set(null)
    setLedgerId(null)
    await loadSession()
    setUser(user)
  }, [loadSession])

  const ledger = shares.sharedWithMe.find((p) => p.id === ledgerId) ?? null

  const value = useMemo<AppState>(() => ({
    user, loading, categories, ledger, shares, setShares, switchLedger,
    currency: ledger?.currency ?? user?.currency ?? 'COP',
    categoryById: new Map(categories.map((c) => [c.id, c])),
    period, setPeriod, version,
    refresh: () => setVersion((v) => v + 1),
    login, register, logout, setUser, reloadCategories,
    quickAdd,
    openQuickAdd: (kind = 'expense') => setQuickAdd({ open: true, kind }),
    closeQuickAdd: () => setQuickAdd((q) => ({ ...q, open: false })),
  }), [user, loading, categories, ledger, shares, switchLedger, period, version, login, register, logout, reloadCategories, quickAdd])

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
