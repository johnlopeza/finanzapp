// Cliente HTTP de la API. Guarda el token JWT en localStorage y lo envía como Bearer.
import type { Budget, Category, Expense, Income, MonthSummary, SharesInfo, User } from '../../shared/types'

export interface ImportPayload {
  expenses?: { category_id: string; amount: number; date: string; description: string; payment_method: string; import_ref?: string }[]
  incomes?: { amount: number; date: string; description: string; import_ref?: string }[]
  budgets?: { category_id: string; year: number; month: number; limit_amount: number }[]
}
export interface ImportResult {
  expenses: { inserted: number; skipped: number }
  incomes: { inserted: number; skipped: number }
  budgets: { saved: number }
}

const TOKEN_KEY = 'finanzapp.token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

const LEDGER_KEY = 'finanzapp.ledger'

/** Finanzas activas: null = las propias; un id = las de alguien que las compartió conmigo. */
export const ledgerStore = {
  get: () => localStorage.getItem(LEDGER_KEY),
  set: (id: string | null) => (id ? localStorage.setItem(LEDGER_KEY, id) : localStorage.removeItem(LEDGER_KEY)),
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onUnauthorized: (() => void) | null = null
let onForbiddenLedger: (() => void) | null = null
export function setForbiddenLedgerHandler(fn: () => void) {
  onForbiddenLedger = fn
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = tokenStore.get()
  const ledger = ledgerStore.get()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(token && ledger ? { 'x-ledger': ledger } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Sin conexión. Revisa tu internet e inténtalo de nuevo.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.()
    if (res.status === 403 && ledger) onForbiddenLedger?.()
    throw new ApiError(res.status, data.error ?? 'Ocurrió un error inesperado')
  }
  return data as T
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') s.set(k, String(v))
  const str = s.toString()
  return str ? `?${str}` : ''
}

export const api = {
  register: (b: { email: string; password: string; name: string; currency?: string }) =>
    request<{ token: string; user: User }>('POST', '/auth/register', b),
  login: (b: { email: string; password: string }) => request<{ token: string; user: User }>('POST', '/auth/login', b),
  me: () => request<User>('GET', '/me'),
  updateMe: (b: Partial<Pick<User, 'name' | 'currency' | 'monthly_savings_goal' | 'period_start_day'>>) => request<User>('PATCH', '/me', b),

  categories: () => request<Category[]>('GET', '/categories'),
  createCategory: (b: Omit<Category, 'id'>) => request<Category>('POST', '/categories', b),
  updateCategory: (id: string, b: Partial<Omit<Category, 'id'>>) => request<Category>('PATCH', `/categories/${id}`, b),
  deleteCategory: (id: string) => request<{ ok: true }>('DELETE', `/categories/${id}`),

  expenses: (f: { from?: string; to?: string; category_id?: string; q?: string } = {}) =>
    request<Expense[]>('GET', `/expenses${qs(f)}`),
  createExpense: (b: Omit<Expense, 'id' | 'created_at'>) => request<Expense>('POST', '/expenses', b),
  updateExpense: (id: string, b: Partial<Omit<Expense, 'id' | 'created_at'>>) => request<Expense>('PATCH', `/expenses/${id}`, b),
  deleteExpense: (id: string) => request<{ ok: true }>('DELETE', `/expenses/${id}`),

  incomes: (f: { from?: string; to?: string } = {}) => request<Income[]>('GET', `/incomes${qs(f)}`),
  createIncome: (b: Omit<Income, 'id' | 'created_at'>) => request<Income>('POST', '/incomes', b),
  deleteIncome: (id: string) => request<{ ok: true }>('DELETE', `/incomes/${id}`),

  budgets: (year: number, month: number) => request<Budget[]>('GET', `/budgets${qs({ year, month })}`),
  setBudget: (b: Omit<Budget, 'id'>) => request<Budget>('PUT', '/budgets', b),
  deleteBudget: (id: string) => request<{ ok: true }>('DELETE', `/budgets/${id}`),
  copyBudgets: (b: { from_year: number; from_month: number; to_year: number; to_month: number }) =>
    request<{ copied: number }>('POST', '/budgets/copy', b),

  summary: (year: number, month: number, range?: { from: string; to: string }) =>
    request<MonthSummary>('GET', `/summary${qs({ year, month, ...(range ?? {}) })}`),

  importData: (b: ImportPayload) => request<ImportResult>('POST', '/import', b),
  reset: (resetCategories: boolean) =>
    request<{ expenses: number; incomes: number; budgets: number }>('POST', '/reset', { confirm: 'BORRAR', reset_categories: resetCategories }),
  /** Descarga un Google Sheet / .xlsx de Drive compartido por enlace. */
  async downloadSheet(url: string): Promise<Blob> {
    const res = await fetch(`/api/import/sheet?url=${encodeURIComponent(url)}`, { headers: { authorization: `Bearer ${tokenStore.get()}` } })
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? 'No pude descargar el archivo')
    return res.blob()
  },

  shares: () => request<SharesInfo>('GET', '/shares'),
  share: (email: string) => request<SharesInfo>('POST', '/shares', { email }),
  removeMember: (id: string) => request<SharesInfo>('DELETE', `/shares/members/${id}`),
  leaveShared: (id: string) => request<SharesInfo>('DELETE', `/shares/shared/${id}`),
}
