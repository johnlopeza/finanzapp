// Lectores de importación: extracto PDF (datos sintéticos), hojas de planificación y CSV.
import { describe, expect, it } from 'vitest'
import { parseDaviviendaStatement, parseStatementAmount, type TextItem } from '../shared/statement'
import { analyzeSheet, buildSheetPayload, extractItems, groupTotals, type Cell } from '../shared/sheet'
import { categorize } from '../shared/categorize'
import { parseCsv } from '../shared/csv'
import { googleFileId } from '../server/api'

const t = (str: string, x: number, y: number, w = str.length * 5): TextItem => ({ str, x, y, w })
function mov(y: number, d: string, m: string, amount: string, sign: string, doc: string, desc: string, office = 'Bogota') {
  return [t(d, 30, y), t(m, 50, y), t(`$ ${amount}`, 80, y, 60), t(sign, 160, y, 4), t(doc, 180, y, 25), t(desc, 230, y, 150), t(office, 480, y)]
}

describe('extracto Davivienda', () => {
  const page1: TextItem[] = [
    t('INFORME DEL MES: NOVIEMBRE /2026', 300, 780, 200),
    t('Apreciado Cliente', 30, 740), t('PEDRO PRUEBA PEREZ', 30, 728),
    ...mov(600, '03', '11', '120,000.00', '-', '1001', 'Compra Supermercado Exito'),
    ...mov(585, '05', '11', '3,500,000.00', '+', '0', 'Abono Nomina Empresa SAS'),
    ...mov(570, '07', '11', '50,000.00', '-', '1002', 'Transferencia Llave Bre-B'),
    t('3001234567', 230, 562, 50),
    ...mov(550, '08', '11', '200,000.00', '-', '1003', 'Retiro Cajero Automatico'),
  ]
  const page2: TextItem[] = [
    ...mov(600, '10', '11', '480.00', '-', '0', 'Gravamen 4x1000'),
    ...mov(585, '10', '11', '480.00', '-', '0', 'Gravamen 4x1000'),
    ...mov(570, '12', '11', '1,000,000.00', '-', '1004', 'Transferencia a PEDRO PRUEBA PEREZ'),
  ]
  const r = parseDaviviendaStatement([page1, page2])

  it('lee periodo, titular y movimientos', () => {
    expect(r).toMatchObject({ bank: 'Davivienda', holder: 'PEDRO PRUEBA PEREZ', year: 2026, month: 11 })
    expect(r.movements).toHaveLength(7)
    expect(r.movements[0]).toMatchObject({ date: '2026-11-03', amount: 120000, kind: 'expense', category: 'Alimentación', doc: '1001', office: 'Bogota' })
    expect(r.movements[1]).toMatchObject({ amount: 3500000, kind: 'income' })
  })
  it('une líneas de continuación y categoriza', () => {
    expect(r.movements[2].description).toBe('Transferencia Llave Bre-B 3001234567')
    expect(r.movements[2].payment_method).toBe('transferencia')
    expect(r.movements[3]).toMatchObject({ category: 'Otros', payment_method: 'efectivo' })
  })
  it('referencias únicas aunque el movimiento se repita, y marca transferencias propias', () => {
    const refs = r.movements.map((m) => m.import_ref)
    expect(new Set(refs).size).toBe(refs.length)
    expect(refs[5]).toBe(`${refs[4]}:2`)
    expect(r.movements[6].ownTransfer).toBe(true)
    expect(r.movements[0].ownTransfer).toBe(false)
  })
  it('rechaza PDFs que no son extractos', () => {
    expect(() => parseDaviviendaStatement([[t('Factura electrónica', 10, 10)]])).toThrow(/No reconozco/)
  })
  it('montos en ambos formatos', () => {
    expect(parseStatementAmount('$ 1,234,567.89')).toBe(1234567.89)
    expect(parseStatementAmount('1.234.567,89')).toBe(1234567.89)
  })
  it('categorías por palabra clave', () => {
    expect(categorize('Compra Netflix.com').category).toBe('Entretenimiento')
    expect(categorize('Pago PSE Enel Codensa')).toEqual({ category: 'Servicios', payment_method: 'transferencia' })
    expect(categorize('Algo raro').category).toBe('Otros')
  })
})

describe('hoja de planificación', () => {
  const rows: Cell[][] = [
    ['Planificación 2026'],
    ['Categoría', 'Concepto', 'Enero', 'Febrero', 'Marzo', 'Notas'],
    ['Vivienda', 'Arriendo', 1500000, 1500000, 1600000, null],
    [null, 'Administración', 200000, 200000, 210000, null],
    ['Servicios', 'Luz', 90000, 95000, 0, null],
    [null, 'Internet', 80000, 80000, 85000, 3],
    [null, 'Total', 1870000, 1875000, 1895000, null],
  ]
  it('elige la última columna con datos e ignora columnas sueltas', () => {
    const a = analyzeSheet(rows)!
    expect(a.headerRow).toBe(1)
    expect(a.columns.map((c) => c.label)).toEqual(['Enero', 'Febrero', 'Marzo', 'Notas'])
    expect(rows[1][a.defaultColumn!]).toBe('Marzo')
    const items = extractItems(rows, a, a.defaultColumn!)
    expect(items).toEqual([
      { group: 'Vivienda', description: 'Arriendo', amount: 1600000 },
      { group: 'Vivienda', description: 'Administración', amount: 210000 },
      { group: 'Servicios', description: 'Internet', amount: 85000 },
    ])
    expect(groupTotals(items)).toEqual([
      { group: 'Vivienda', total: 1810000, count: 2 },
      { group: 'Servicios', total: 85000, count: 1 },
    ])
  })
  it('null si no hay datos numéricos', () => {
    expect(analyzeSheet([['a', 'b', 'c'], ['x', 'y', 'z']])).toBeNull()
  })
})

describe('CSV y enlaces de Google', () => {
  it('detecta separador y formatos numéricos', () => {
    expect(parseCsv('Cat;Desc;Monto\nVivienda;"Arriendo; apto";1.500.000\nComida;Mercado;"45.300,50"\n')).toEqual([
      ['Cat', 'Desc', 'Monto'], ['Vivienda', 'Arriendo; apto', 1500000], ['Comida', 'Mercado', 45300.5],
    ])
    expect(parseCsv('a,b\n"1,200,000",x')).toEqual([['a', 'b'], [1200000, 'x']])
  })
  it('extrae el id solo de enlaces de Google', () => {
    expect(googleFileId('https://docs.google.com/spreadsheets/d/abc_DEF-123456789/edit?usp=sharing')).toBe('abc_DEF-123456789')
    expect(googleFileId('https://drive.google.com/file/d/abc_DEF-123456789/view')).toBe('abc_DEF-123456789')
    expect(googleFileId('https://evil.com/spreadsheets/d/abc_DEF-123456789/')).toBeNull()
    expect(googleFileId('http://docs.google.com/spreadsheets/d/abc_DEF-123456789/')).toBeNull()
    expect(googleFileId('no es url')).toBeNull()
  })
})

describe('carga de la hoja como movimientos y presupuesto', () => {
  const items = [
    { group: 'Vivienda', description: 'Arriendo', amount: 1600000 },
    { group: 'Vivienda', description: 'Administración', amount: 210000.5 },
    { group: 'Servicios', description: 'Internet', amount: 85000 },
  ]
  const cat = (r: { group: string }) => `id-${r.group}`
  it('"both" crea un gasto por fila y el presupuesto sumado por categoría', () => {
    const p = buildSheetPayload(items, 'both', '2026-12', cat)
    expect(p.expenses).toHaveLength(3)
    expect(p.expenses![1]).toEqual({ category_id: 'id-Vivienda', amount: 210000.5, date: '2026-12-01', description: 'Administración', payment_method: 'otro', import_ref: 'sheet:2026-12:vivienda:administracion' })
    expect(p.budgets).toEqual([
      { category_id: 'id-Vivienda', year: 2026, month: 12, limit_amount: 1810000.5 },
      { category_id: 'id-Servicios', year: 2026, month: 12, limit_amount: 85000 },
    ])
    expect(p.incomes).toBeUndefined()
  })
  it('filas repetidas no se pierden como duplicadas', () => {
    const p = buildSheetPayload([...items, { group: 'Vivienda', description: 'Arriendo', amount: 5 }], 'both', '2026-12', cat)
    expect(p.expenses!.map((e) => e.import_ref)).toEqual([
      'sheet:2026-12:vivienda:arriendo', 'sheet:2026-12:vivienda:administracion', 'sheet:2026-12:servicios:internet', 'sheet:2026-12:vivienda:arriendo:2',
    ])
  })
  it('modos sueltos', () => {
    expect(Object.keys(buildSheetPayload(items, 'budgets', '2026-12', cat))).toEqual(['budgets'])
    expect(Object.keys(buildSheetPayload(items, 'expenses', '2026-12', cat))).toEqual(['expenses'])
    const inc = buildSheetPayload(items, 'incomes', '2027-01', cat)
    expect(Object.keys(inc)).toEqual(['incomes'])
    expect(inc.incomes![0]).toMatchObject({ date: '2027-01-01', description: 'Vivienda · Arriendo' })
  })
})
