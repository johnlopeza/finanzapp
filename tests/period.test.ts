// Periodos personalizados (ciclo de pago, p. ej. del 25 al 24) y resumen por rango.
import { describe, expect, it } from 'vitest'
import { buildMonthSummary, periodContaining, periodRange, projectPeriodEnd, shiftRange } from '../shared/finance'
import { periodLabel } from '../src/lib/format'

describe('periodos', () => {
  it('ciclo del 25 al 24: el periodo de diciembre va del 25 nov al 24 dic', () => {
    expect(periodRange(2026, 12, 25)).toEqual({ from: '2026-11-25', to: '2026-12-24' })
    expect(periodRange(2027, 1, 25)).toEqual({ from: '2026-12-25', to: '2027-01-24' })
    expect(periodRange(2026, 12, 1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    // Marzo con ciclo del 28: del 28 feb al 27 mar
    expect(periodRange(2027, 3, 28)).toEqual({ from: '2027-02-28', to: '2027-03-27' })
  })
  it('periodo que contiene una fecha', () => {
    expect(periodContaining('2026-12-08', 25)).toMatchObject({ year: 2026, month: 12, from: '2026-11-25', to: '2026-12-24' })
    expect(periodContaining('2026-12-26', 25)).toMatchObject({ year: 2027, month: 1, from: '2026-12-25' })
    expect(periodContaining('2026-12-08', 1)).toMatchObject({ year: 2026, month: 12, from: '2026-12-01', to: '2026-12-31' })
  })
  it('correr un rango libre mes a mes', () => {
    expect(shiftRange('2026-11-25', '2026-12-24', 1)).toEqual({ from: '2026-12-25', to: '2027-01-24' })
    expect(shiftRange('2026-12-01', '2026-12-31', -10)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(shiftRange('2026-01-31', '2026-02-27', 1)).toEqual({ from: '2026-02-28', to: '2026-03-27' })
  })
  it('etiqueta', () => {
    expect(periodLabel({ year: 2026, month: 12, from: '2026-12-01', to: '2026-12-31' })).toBe('Diciembre 2026')
    expect(periodLabel({ year: 2026, month: 12, from: '2026-11-25', to: '2026-12-24' })).toBe('25 nov – 24 dic')
    expect(periodLabel({ year: 2027, month: 1, from: '2026-12-25', to: '2027-01-24' })).toBe('25 dic – 24 ene 2027')
  })
  it('proyección al cierre del periodo', () => {
    // 10 días transcurridos de 30, 100.000 variables → 300.000
    expect(projectPeriodEnd(100_000, '2026-11-25', '2026-12-24', '2026-12-04')).toBe(300_000)
    expect(projectPeriodEnd(100_000, '2026-11-25', '2026-12-24', '2026-12-30')).toBe(100_000)
  })
  it('resumen por rango: cuenta gastos del 25 al 24 y el presupuesto del mes final', () => {
    const cat = { id: 'c1', name: 'Mercado', icon: '🛒', color: '#000', type: 'variable' as const }
    const exp = (date: string, amount: number) => ({ id: date, category_id: 'c1', amount, date, description: '', payment_method: 'debito' as const, created_at: `${date}T10:00:00Z` })
    const s = buildMonthSummary({
      year: 2026, month: 12, from: '2026-11-25', to: '2026-12-24', categories: [cat],
      expenses: [exp('2026-11-24', 1), exp('2026-11-25', 10), exp('2026-12-24', 20), exp('2026-12-25', 100)],
      incomes: [{ id: 'i', amount: 500, date: '2026-11-25', description: '', created_at: '' }],
      budgets: [{ id: 'b', category_id: 'c1', year: 2026, month: 12, limit_amount: 40 }],
      savingsGoal: 0,
    })
    expect(s).toMatchObject({ from: '2026-11-25', to: '2026-12-24', spent: 30, income: 500, budgetTotal: 40, budgetRemaining: 10 })
    expect(s.daily).toHaveLength(30)
    expect(s.daily[0]).toEqual({ day: 25, date: '2026-11-25', amount: 10 })
    expect(s.daily[29]).toEqual({ day: 24, date: '2026-12-24', amount: 20 })
  })
})
