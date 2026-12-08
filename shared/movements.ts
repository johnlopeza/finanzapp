// Lector de hojas de MOVIMIENTOS (extracto exportado a Google Sheets / Excel / CSV):
// columnas tipo "Fecha | Movimiento | Valor | … | Categoría | Descripción". Valores negativos = gastos (salen de la cuenta).
import { categorize, normalize } from './categorize'
import type { Cell } from './sheet'
import type { StatementMovement } from './statement'

export interface SheetMovement extends StatementMovement {
  /** De dónde salió la categoría sugerida */
  categorySource: 'sheet' | 'learned' | 'auto'
  /** Detalle/rubro escrito en la hoja (p. ej. "Farmacia") */
  detail: string
  /** Fila que conviene revisar (p. ej. un valor positivo sin categoría de ingreso) */
  needsReview: string | null
}

export interface MovementsLayout {
  headerRow: number
  date: number
  description: number
  amount: number
  category: number | null
  detail: number | null
}

const find = (header: string[], re: RegExp, except: (number | null)[] = []) =>
  header.findIndex((h, i) => re.test(h) && !except.includes(i))

/** Detecta si la hoja es una lista de movimientos (fecha + descripción + valor). */
export function detectMovementsSheet(rows: Cell[][]): MovementsLayout | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const header = (rows[r] ?? []).map((c) => (typeof c === 'string' ? normalize(c) : ''))
    const date = find(header, /^fecha/)
    const amount = find(header, /^(valor|monto|importe|cantidad)/)
    if (date < 0 || amount < 0) continue
    let description = find(header, /^(movimiento|concepto|detalle|transaccion)/)
    const category = find(header, /^categor/)
    if (description < 0) description = find(header, /^descripci/)
    if (description < 0) continue
    const detail = find(header, /^(descripci|subcategor|rubro)/, [description])
    return { headerRow: r, date, description, amount, category: category < 0 ? null : category, detail: detail < 0 ? null : detail }
  }
  return null
}

/** Fecha de una celda: Date, número de serie de Excel/Sheets, "dd/mm/aaaa" o "aaaa-mm-dd". */
export function cellDate(v: Cell): string | null {
  const iso = (y: number, m: number, d: number) =>
    y > 1999 && y < 2101 && m >= 1 && m <= 12 && d >= 1 && d <= 31
      ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null
  if (v instanceof Date && !Number.isNaN(v.getTime())) return iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate())
  if (typeof v === 'number' && v > 30000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000)
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  if (typeof v === 'string') {
    const s = v.trim()
    let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
    if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]))
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
    if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]))
  }
  return null
}

/** Monto de una celda: número o texto "-$45.000,00" / "$1,234.56". */
export function cellAmount(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  let s = v.replace(/[$\s]|COP/gi, '')
  const neg = /^-|^\(.*\)$|-$/.test(s)
  s = s.replace(/[()-]/g, '')
  if (!/^[\d.,]+$/.test(s)) return null
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{1,2}$/.test(s)) s = s.replace(/,/g, '')
  else s = s.replace(/[.,]/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}

const text = (v: Cell) => (v === null || v === undefined ? '' : String(v).trim())
const UNCLASSIFIED = /^(por clasificar|sin clasificar|sin categoria|pendiente|\?)?$/
const INCOME_HINT = /ingreso|rendimiento|abono|nomina|salario|sueldo|intereses|reembolso|devolucion|transferencia de |recibid|consignacion|deposito|mercadolibre|pago recibido/
/** Clave del comercio para aprender categorías de otras filas de la misma hoja. */
const merchantKey = (desc: string) => normalize(desc).replace(/^(compra|pago a|pago|compra en)\s+/, '').replace(/[^a-z0-9 ]/g, '').trim()
const isPersonTransfer = (desc: string) => /^transferencia a /.test(normalize(desc))

/** Convierte la hoja en movimientos con categoría sugerida. */
export function parseMovementsSheet(rows: Cell[][], layout: MovementsLayout): SheetMovement[] {
  type Raw = { date: string; value: number; desc: string; cat: string; detail: string }
  const raws: Raw[] = []
  for (const r of rows.slice(layout.headerRow + 1)) {
    const date = cellDate(r[layout.date])
    const value = cellAmount(r[layout.amount])
    const desc = text(r[layout.description])
    if (!date || value === null || Math.abs(value) < 0.01 || !desc) continue
    raws.push({ date, value, desc, cat: layout.category === null ? '' : text(r[layout.category]), detail: layout.detail === null ? '' : text(r[layout.detail]) })
  }

  // Lo que el usuario ya categorizó en su hoja enseña a categorizar el resto (mismo comercio).
  const learned = new Map<string, { cat: string; detail: string }>()
  for (const x of raws) {
    if (x.value < 0 && !UNCLASSIFIED.test(normalize(x.cat)) && !isPersonTransfer(x.desc)) {
      learned.set(merchantKey(x.desc), { cat: x.cat, detail: x.detail })
    }
  }

  const seen = new Map<string, number>()
  return raws.map((x) => {
    const kind: 'expense' | 'income' = x.value < 0 ? 'expense' : 'income'
    const amount = Math.round(Math.abs(x.value) * 100) / 100
    const auto = categorize(x.desc)
    let category = x.cat
    let detail = x.detail
    let categorySource: SheetMovement['categorySource'] = 'sheet'
    if (UNCLASSIFIED.test(normalize(category))) {
      const l = isPersonTransfer(x.desc) ? undefined : learned.get(merchantKey(x.desc))
      if (l) { category = l.cat; detail = detail || l.detail; categorySource = 'learned' }
      else { category = auto.category; categorySource = 'auto' }
    }
    let needsReview: string | null = null
    if (kind === 'income' && !INCOME_HINT.test(normalize(`${x.cat} ${x.desc} ${x.detail}`))) {
      needsReview = 'Valor positivo: ¿es un ingreso?'
    }
    const description = (detail && normalize(detail) !== normalize(x.desc) ? `${x.desc} · ${detail}` : x.desc).slice(0, 140)
    const base = `mov:${x.date}:${amount}:${kind}:${normalize(x.desc).slice(0, 80)}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return {
      date: x.date, amount, kind, description, doc: '', office: '', detail,
      category, categorySource, payment_method: auto.payment_method, ownTransfer: false, needsReview,
      import_ref: n > 1 ? `${base}:${n}` : base,
    }
  })
}
