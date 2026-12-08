// Hoja de movimientos (extracto pasado a Google Sheets): negativos = gastos, categorías de la hoja y aprendidas.
import { describe, expect, it } from 'vitest'
import { cellAmount, cellDate, detectMovementsSheet, parseMovementsSheet } from '../shared/movements'
import { analyzeSheet } from '../shared/sheet'
import type { Cell } from '../shared/sheet'

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
const rows: Cell[][] = [
  ['Fecha', 'Movimiento', 'Valor', 'Llave destino', 'Nombre de quien recibe', 'Entidad destino', 'Categoría', 'Descripción', 'Por revisar'],
  [d('2026-12-07'), 'Agua', 223535],
  [d('2026-12-06'), 'Compra TEATRO BOLETAS', -45000, '', '', '', 'Otros', 'Tickets'],
  [d('2026-12-06'), 'Transferencia a Persona Uno', -10000, '3000000000', 'Persona Uno', '', 'Por clasificar', '', 'Transferencia a persona'],
  [d('2026-12-05'), 'Compra DROGUERIA SALUDABLE', -14600, '', '', '', 'Salud', 'Farmacia'],
  [d('2026-12-03'), 'Compra DROGUERIA SALUDABLE', -15500, '', '', '', 'Por clasificar', ''],
  [d('2026-12-03'), 'Compra DROGUERIA SALUDABLE', -15500, '', '', '', 'Por clasificar', ''],
  [d('2026-12-02'), 'Compra TIENDA D1 CENTRO', -28180, '', '', '', '', ''],
  [d('2026-12-01'), 'Compra COMERCIO RARO', -40000, '', '', '', 'Por clasificar', ''],
  [d('2026-11-30'), 'Rendimientos financieros', 14.89, '', '', '', 'Ingresos', 'Rendimientos'],
  [d('2026-11-26'), 'Pago a Inmobiliaria XYZ', -1827900, '', '', '', 'Gastos Fijos', 'Arriendo y Administracion'],
  [null, null, null],
  ['', 'Total', -1980000],
]

describe('hoja de movimientos', () => {
  const layout = detectMovementsSheet(rows)!
  const movs = parseMovementsSheet(rows, layout)

  it('detecta las columnas', () => {
    expect(layout).toEqual({ headerRow: 0, date: 0, description: 1, amount: 2, category: 6, detail: 7 })
    expect(detectMovementsSheet([['Categoría', 'Descripción', 'Enero'], ['A', 'b', 1]])).toBeNull()
  })

  it('negativos son gastos, positivos ingresos; omite filas sin fecha', () => {
    expect(movs).toHaveLength(10)
    expect(movs.filter((m) => m.kind === 'income').map((m) => m.description)).toEqual(['Agua', 'Rendimientos financieros · Rendimientos'])
    expect(movs[1]).toMatchObject({ date: '2026-12-06', amount: 45000, kind: 'expense', category: 'Otros', categorySource: 'sheet', description: 'Compra TEATRO BOLETAS · Tickets' })
    expect(movs[8]).toMatchObject({ amount: 14.89, kind: 'income', needsReview: null })
  })

  it('marca para revisar un positivo que no parece ingreso', () => {
    expect(movs[0].needsReview).toMatch(/ingreso/)
  })

  it('categoriza "Por clasificar": aprende de la hoja, luego por comercio', () => {
    expect(movs[4]).toMatchObject({ category: 'Salud', categorySource: 'learned', description: 'Compra DROGUERIA SALUDABLE · Farmacia' })
    expect(movs[6]).toMatchObject({ category: 'Alimentación', categorySource: 'auto' })
    expect(movs[7]).toMatchObject({ category: 'Otros', categorySource: 'auto' })
    // Las transferencias a personas no "aprenden" de otras filas
    expect(movs[2]).toMatchObject({ category: 'Otros', categorySource: 'auto', payment_method: 'transferencia' })
  })

  it('referencias estables y únicas aunque haya filas iguales', () => {
    const refs = movs.map((m) => m.import_ref)
    expect(new Set(refs).size).toBe(refs.length)
    expect(refs[5]).toBe(`${refs[4]}:2`)
    expect(parseMovementsSheet(rows, layout).map((m) => m.import_ref)).toEqual(refs)
  })

  it('la hoja de movimientos no se confunde con una de planificación', () => {
    // analyzeSheet puede leerla, pero detectMovementsSheet tiene prioridad en la pantalla
    expect(detectMovementsSheet([['Categoría', 'Descripción', 'Presupuesto'], ['Servicios', 'Agua', 1000]])).toBeNull()
    expect(analyzeSheet([['Categoría', 'Descripción', 'Presupuesto'], ['Servicios', 'Agua', 1000], ['Servicios', 'Gas', 500]])).not.toBeNull()
  })
})

describe('celdas', () => {
  it('fechas en varios formatos', () => {
    expect(cellDate(d('2026-12-07'))).toBe('2026-12-07')
    expect(cellDate(46363)).toBe('2026-12-07')
    expect(cellDate('07/12/2026')).toBe('2026-12-07')
    expect(cellDate('2026-12-07')).toBe('2026-12-07')
    expect(cellDate('Total')).toBeNull()
    expect(cellDate(12)).toBeNull()
  })
  it('montos en texto', () => {
    expect(cellAmount('-$45.000,00')).toBe(-45000)
    expect(cellAmount('$14,89')).toBe(14.89)
    expect(cellAmount('$1,234.56')).toBe(1234.56)
    expect(cellAmount('$223.535')).toBe(223535)
    expect(cellAmount('(5.000)')).toBe(-5000)
    expect(cellAmount('abc')).toBeNull()
    expect(cellAmount(-10)).toBe(-10)
  })
})
