// Cliente HTTP de la API. Guarda el token JWT en localStorage y lo envía como Bearer.
import type { Budget, Category, Expense, Income, MonthSummary, User } from '../../shared/types'

const TOKEN_KEY = 'finanzapp.token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Sin conexión. Revisa tu internet e inténtalo de nuevo.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.()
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
  updateMe: (b: Partial<Pick<User, 'name' | 'currency' | 'monthly_savings_goal'>>) => request<User>('PATCH', '/me', b),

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

  summary: (year: number, month: number) => request<MonthSummary>('GET', `/summary${qs({ year, month })}`),
}
