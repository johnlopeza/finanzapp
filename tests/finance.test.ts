import { describe, expect, it } from 'vitest'
import {
  budgetStatus,
  buildMonthSummary,
  daysInMonth,
  monthRange,
  projectMonthEnd,
  remainingBudget,
  round2,
  shiftMonth,
} from '../shared/finance'
import type { Category, Expense } from '../shared/types'

const cat = (id: string, name = id): Category => ({ id, name, icon: '•', color: '#000000', type: 'variable' })
const exp = (id: string, category_id: string, amount: number, date: string): Expense => ({
  id, category_id, amount, date, description: '', payment_method: 'efectivo', created_at: `${date}T12:00:00Z`,
})

describe('budgetStatus (semáforo)', () => {
  it('verde por debajo del 80 %', () => expect(budgetStatus(79, 100)).toBe('ok'))
  it('amarillo desde el 80 % hasta el 100 %', () => {
    expect(budgetStatus(80, 100)).toBe('warning')
    expect(budgetStatus(100, 100)).toBe('warning')
  })
  it('rojo al superar el 100 %', () => expect(budgetStatus(100.01, 100)).toBe('over'))
  it('sin presupuesto definido', () => expect(budgetStatus(50, null)).toBe('none'))
  it('presupuesto en cero', () => {
    expect(budgetStatus(0, 0)).toBe('ok')
    expect(budgetStatus(1, 0)).toBe('over')
  })
})

describe('cálculos básicos', () => {
  it('redondea sin errores de coma flotante', () => expect(round2(0.1 + 0.2)).toBe(0.3))
  it('presupuesto restante puede ser negativo', () => {
    expect(remainingBudget(300_000, 500_000)).toBe(200_000)
    expect(remainingBudget(650_000.5, 500_000)).toBe(-150_000.5)
  })
  it('días del mes, incluyendo bisiestos', () => {
    expect(daysInMonth(2024, 2)).toBe(29)
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(daysInMonth(2026, 12)).toBe(31)
  })
  it('rango del mes', () => expect(monthRange(2026, 4)).toEqual({ from: '2026-04-01', to: '2026-04-30' }))
  it('desplaza meses cruzando el año', () => {
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
  })
  it('proyecta el gasto al final del mes en curso', () => {
    expect(projectMonthEnd(100_000, 2026, 12, new Date(2026, 11, 10))).toBe(310_000)
    expect(projectMonthEnd(100_000, 2026, 11, new Date(2026, 11, 10))).toBe(100_000)
    // Los fijos no se extrapolan: 1.4 M de arriendo + 100 k variables en 10 días → 1.4 M + 310 k
    expect(projectMonthEnd(1_500_000, 2026, 12, new Date(2026, 11, 10), 1_400_000)).toBe(1_710_000)
  })
})

describe('buildMonthSummary', () => {
  const categories = [cat('food', 'Comida'), cat('rent', 'Arriendo'), cat('fun', 'Ocio')]
  const expenses = [
    exp('1', 'food', 120_000, '2026-12-01'),
    exp('2', 'food', 300_000, '2026-12-05'),
    exp('3', 'rent', 1_200_000, '2026-12-02'),
    exp('4', 'fun', 50_000, '2026-12-05'),
    exp('5', 'food', 999_999, '2026-11-30'), // otro mes: se ignora
  ]
  const s = buildMonthSummary({
    year: 2026,
    month: 12,
    categories,
    expenses,
    incomes: [{ id: 'i', amount: 3_000_000, date: '2026-12-01', description: '', created_at: '' }],
    budgets: [
      { id: 'b1', category_id: 'food', year: 2026, month: 12, limit_amount: 500_000 },
      { id: 'b2', category_id: 'rent', year: 2026, month: 12, limit_amount: 1_200_000 },
      { id: 'b3', category_id: 'fun', year: 2026, month: 11, limit_amount: 1 }, // otro mes
    ],
    savingsGoal: 1_000_000,
  })

  it('totales de ingresos, gastos y ahorro', () => {
    expect(s.income).toBe(3_000_000)
    expect(s.spent).toBe(1_670_000)
    expect(s.savings).toBe(1_330_000)
    expect(s.savingsProgress).toBe(1)
  })
  it('presupuesto disponible solo cuenta categorías presupuestadas', () => {
    expect(s.budgetTotal).toBe(1_700_000)
    expect(s.budgetRemaining).toBe(1_700_000 - 1_620_000)
  })
  it('agrupa por categoría ordenado por gasto, con semáforo', () => {
    expect(s.byCategory.map((c) => c.category.id)).toEqual(['rent', 'food', 'fun'])
    const food = s.byCategory.find((c) => c.category.id === 'food')!
    expect(food).toMatchObject({ spent: 420_000, limit: 500_000, remaining: 80_000, status: 'warning' })
    expect(s.byCategory.find((c) => c.category.id === 'fun')!.status).toBe('none')
  })
  it('serie diaria con un punto por día', () => {
    expect(s.daily).toHaveLength(31)
    expect(s.daily[4]).toEqual({ day: 5, date: '2026-12-05', amount: 350_000 })
  })
  it('últimos movimientos más recientes primero', () => {
    expect(s.recent).toHaveLength(4)
    expect(s.recent.at(-1)!.id).toBe('1')
    expect(s.recent.every((e) => e.date.startsWith('2026-12'))).toBe(true)
    expect(s.recent[0].date >= s.recent[1].date).toBe(true)
  })
  it('progreso de ahorro acotado entre 0 y 1', () => {
    const neg = buildMonthSummary({ year: 2026, month: 12, categories, expenses, incomes: [], budgets: [], savingsGoal: 100 })
    expect(neg.savings).toBeLessThan(0)
    expect(neg.savingsProgress).toBe(0)
  })
})
