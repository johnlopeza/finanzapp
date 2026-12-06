// Tipos compartidos entre el frontend (src/) y el backend (server/).

export type CategoryType = 'fijo' | 'variable'
export type PaymentMethod = 'efectivo' | 'debito' | 'credito' | 'transferencia' | 'otro'

export const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: string }[] = [
  { value: 'efectivo', label: 'Efectivo', icon: '💵' },
  { value: 'debito', label: 'Débito', icon: '💳' },
  { value: 'credito', label: 'Crédito', icon: '🏦' },
  { value: 'transferencia', label: 'Transferencia', icon: '📲' },
  { value: 'otro', label: 'Otro', icon: '🔹' },
]

export interface User {
  id: string
  email: string
  name: string
  currency: string
  monthly_savings_goal: number
  created_at: string
}

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  type: CategoryType
}

export interface Expense {
  id: string
  category_id: string
  amount: number
  date: string // YYYY-MM-DD
  description: string
  payment_method: PaymentMethod
  created_at: string
}

export interface Income {
  id: string
  amount: number
  date: string
  description: string
  created_at: string
}

export interface Budget {
  id: string
  category_id: string
  year: number
  month: number
  limit_amount: number
}

export type BudgetStatus = 'ok' | 'warning' | 'over' | 'none'

export interface CategorySummary {
  category: Category
  spent: number
  limit: number | null
  remaining: number | null
  percent: number | null // 0..∞ (1 = 100 %)
  status: BudgetStatus
}

export interface MonthSummary {
  year: number
  month: number
  income: number
  spent: number
  budgetTotal: number
  budgetRemaining: number
  savings: number // ingresos - gastos
  savingsGoal: number
  savingsProgress: number // 0..1
  byCategory: CategorySummary[]
  daily: { day: number; amount: number }[]
  recent: Expense[]
}
