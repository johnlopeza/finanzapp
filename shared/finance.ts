// Lógica financiera pura (sin I/O). Se usa en el servidor y en el cliente, y se prueba en tests/finance.test.ts.
import type {
  Budget,
  BudgetStatus,
  Category,
  CategorySummary,
  Expense,
  Income,
  MonthSummary,
} from './types'

/** Umbral (fracción del presupuesto consumido) a partir del cual el semáforo pasa a amarillo. */
export const WARNING_THRESHOLD = 0.8

/** Redondea a 2 decimales evitando errores de coma flotante. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function sum(values: number[]): number {
  return round2(values.reduce((acc, v) => acc + v, 0))
}

/** Semáforo: verde < 80 %, amarillo 80–100 %, rojo > 100 %. */
export function budgetStatus(spent: number, limit: number | null | undefined): BudgetStatus {
  if (limit === null || limit === undefined) return 'none'
  if (limit <= 0) return spent > 0 ? 'over' : 'ok'
  const pct = spent / limit
  if (pct > 1) return 'over'
  if (pct >= WARNING_THRESHOLD) return 'warning'
  return 'ok'
}

export function remainingBudget(spent: number, limit: number): number {
  return round2(limit - spent)
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** ¿La fecha YYYY-MM-DD cae en el año/mes indicado? */
export function inMonth(date: string, year: number, month: number): boolean {
  const [y, m] = date.split('-').map(Number)
  return y === year && m === month
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, '0')
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(daysInMonth(year, month)).padStart(2, '0')}` }
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 }
}

/**
 * Proyección del gasto al cierre del mes. Los gastos fijos (arriendo, servicios) se cuentan una sola vez;
 * solo los variables se extrapolan según el ritmo diario hasta `today`.
 */
export function projectMonthEnd(spent: number, year: number, month: number, today: Date, fixedSpent = 0): number {
  const total = daysInMonth(year, month)
  const isCurrent = today.getFullYear() === year && today.getMonth() + 1 === month
  if (!isCurrent) return spent
  const elapsed = Math.max(1, today.getDate())
  const variable = Math.max(0, spent - fixedSpent)
  return round2(fixedSpent + (variable / elapsed) * total)
}

export function buildMonthSummary(input: {
  year: number
  month: number
  categories: Category[]
  expenses: Expense[]
  incomes: Income[]
  budgets: Budget[]
  savingsGoal: number
  recentCount?: number
}): MonthSummary {
  const { year, month, categories, savingsGoal } = input
  const expenses = input.expenses.filter((e) => inMonth(e.date, year, month))
  const incomes = input.incomes.filter((i) => inMonth(i.date, year, month))
  const budgets = input.budgets.filter((b) => b.year === year && b.month === month)

  const spentByCat = new Map<string, number>()
  for (const e of expenses) spentByCat.set(e.category_id, (spentByCat.get(e.category_id) ?? 0) + e.amount)
  const limitByCat = new Map(budgets.map((b) => [b.category_id, b.limit_amount]))

  const byCategory: CategorySummary[] = categories
    .map((category) => {
      const spent = round2(spentByCat.get(category.id) ?? 0)
      const limit = limitByCat.has(category.id) ? limitByCat.get(category.id)! : null
      return {
        category,
        spent,
        limit,
        remaining: limit === null ? null : remainingBudget(spent, limit),
        percent: limit === null ? null : limit > 0 ? spent / limit : spent > 0 ? Infinity : 0,
        status: budgetStatus(spent, limit),
      }
    })
    .sort((a, b) => b.spent - a.spent || a.category.name.localeCompare(b.category.name))

  const spent = sum(expenses.map((e) => e.amount))
  const income = sum(incomes.map((i) => i.amount))
  const budgetTotal = sum(budgets.map((b) => b.limit_amount))
  // Solo cuenta el gasto de categorías presupuestadas contra el presupuesto disponible.
  const budgetedSpent = sum(byCategory.filter((c) => c.limit !== null).map((c) => c.spent))
  const savings = round2(income - spent)

  const days = daysInMonth(year, month)
  const daily = Array.from({ length: days }, (_, i) => ({ day: i + 1, amount: 0 }))
  for (const e of expenses) {
    const d = Number(e.date.slice(8, 10))
    daily[d - 1].amount = round2(daily[d - 1].amount + e.amount)
  }

  const recent = [...expenses]
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
    .slice(0, input.recentCount ?? 5)

  return {
    year,
    month,
    income,
    spent,
    budgetTotal,
    budgetRemaining: round2(budgetTotal - budgetedSpent),
    savings,
    savingsGoal,
    savingsProgress: savingsGoal > 0 ? Math.min(1, Math.max(0, savings / savingsGoal)) : 0,
    byCategory,
    daily,
    recent,
  }
}

/** Categorías por defecto creadas al registrarse. Colores en orden fijo de la paleta categórica. */
export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Vivienda', icon: '🏠', color: '#257de0', type: 'fijo' },
  { name: 'Alimentación', icon: '🛒', color: '#f47230', type: 'variable' },
  { name: 'Transporte', icon: '🚌', color: '#00b894', type: 'variable' },
  { name: 'Servicios', icon: '💡', color: '#f2a600', type: 'fijo' },
  { name: 'Restaurantes', icon: '🍔', color: '#ee7fac', type: 'variable' },
  { name: 'Salud', icon: '💊', color: '#008a17', type: 'variable' },
  { name: 'Entretenimiento', icon: '🎬', color: '#6a4ce2', type: 'variable' },
  { name: 'Deudas', icon: '💳', color: '#ec4647', type: 'fijo' },
  { name: 'Otros', icon: '📦', color: '#8a8a8a', type: 'variable' },
]

export const CATEGORY_COLORS = [
  '#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#8a8a8a',
]
