// Estado global: sesión, perfil, categorías, mes seleccionado y una "versión" de datos
// que se incrementa tras cada cambio para que las pantallas vuelvan a cargar.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Category, SharePerson, SharesInfo, User } from '../../shared/types'
import { periodContaining, periodRange, shiftMonth, shiftRange } from '../../shared/finance'
import { api, ledgerStore, setForbiddenLedgerHandler, setUnauthorizedHandler, tokenStore } from '../lib/api'

/** Periodo activo: rango [from, to]; el presupuesto que aplica es el de year/month (mes en que termina). */
export interface Period { year: number; month: number; from: string; to: string; custom: boolean }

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
  /** Va al periodo de ese mes según el ciclo del usuario (p. ej. 25 nov – 24 dic para diciembre). */
  setPeriod: (p: { year: number; month: number }) => void
  /** Rango libre elegido con el selector desde/hasta. */
  setRange: (from: string, to: string) => void
  /** Periodo anterior / siguiente (corre el rango un mes). */
  shiftPeriod: (delta: number) => void
  /** Guarda el día de inicio del ciclo en el perfil y muestra el periodo de ese mes. */
  saveCycle: (startDay: number, show: { year: number; month: number }) => Promise<void>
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
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(!!tokenStore.get())
  const [categories, setCategories] = useState<Category[]>([])
  const [sel, setSel] = useState<{ year: number; month: number; custom?: { from: string; to: string } }>({ year: now.getFullYear(), month: now.getMonth() + 1 })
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

  const startDay = user?.period_start_day ?? 1
  // Al iniciar sesión o cambiar el ciclo, ir al periodo que contiene hoy
  const keepRef = useRef<{ year: number; month: number } | null>(null)
  useEffect(() => {
    const p = keepRef.current ?? periodContaining(todayIso(), startDay)
    keepRef.current = null
    setSel({ year: p.year, month: p.month })
  }, [startDay])
  const saveCycle = useCallback(async (day: number, show: { year: number; month: number }) => {
    const u = await api.updateMe({ period_start_day: day })
    keepRef.current = show
    setUser(u)
    if (u.period_start_day === startDay) { keepRef.current = null; setSel(show) }
  }, [startDay])
  const period = useMemo<Period>(() => sel.custom
    ? { year: sel.year, month: sel.month, ...sel.custom, custom: true }
    : { year: sel.year, month: sel.month, ...periodRange(sel.year, sel.month, startDay), custom: false }, [sel, startDay])
  const setPeriod = useCallback((p: { year: number; month: number }) => setSel({ year: p.year, month: p.month }), [])
  const setRange = useCallback((from: string, to: string) => {
    setSel({ year: Number(to.slice(0, 4)), month: Number(to.slice(5, 7)), custom: { from, to } })
  }, [])
  const shiftPeriod = useCallback((delta: number) => {
    if (period.custom) setRange(...(Object.values(shiftRange(period.from, period.to, delta)) as [string, string]))
    else setSel(shiftMonth(period.year, period.month, delta))
  }, [period, setRange])

  const value = useMemo<AppState>(() => ({
    user, loading, categories, ledger, shares, setShares, switchLedger,
    currency: ledger?.currency ?? user?.currency ?? 'COP',
    categoryById: new Map(categories.map((c) => [c.id, c])),
    period, setPeriod, setRange, shiftPeriod, saveCycle, version,
    refresh: () => setVersion((v) => v + 1),
    login, register, logout, setUser, reloadCategories,
    quickAdd,
    openQuickAdd: (kind = 'expense') => setQuickAdd({ open: true, kind }),
    closeQuickAdd: () => setQuickAdd((q) => ({ ...q, open: false })),
  }), [user, loading, categories, ledger, shares, switchLedger, period, setPeriod, setRange, shiftPeriod, saveCycle, version, login, register, logout, reloadCategories, quickAdd])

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
