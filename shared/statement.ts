// Lector de extractos bancarios en PDF (formato Davivienda: cuenta de ahorros).
// Recibe los fragmentos de texto con su posición (como los entrega pdf.js) y devuelve los movimientos.
import { categorize, normalize } from './categorize'
import type { PaymentMethod } from './types'

export interface TextItem {
  str: string
  x: number
  y: number
  w: number
}

export interface StatementMovement {
  date: string // YYYY-MM-DD
  amount: number
  kind: 'expense' | 'income'
  description: string
  doc: string
  office: string
  /** Sugerencias de la categorización automática */
  category: string
  payment_method: PaymentMethod
  /** Transferencia entre cuentas propias: por defecto no se importa para no contar doble. */
  ownTransfer: boolean
  /** Identificador estable para evitar duplicados al reimportar */
  import_ref: string
}

export interface ParsedStatement {
  bank: string
  holder: string | null
  year: number
  month: number
  movements: StatementMovement[]
}

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
const AMOUNT_RE = /^\$\s*([\d.,]+?)\s*([+-])?$/

/** Convierte "1,234,567.89" (formato del extracto) a número. */
export function parseStatementAmount(s: string): number {
  const clean = s.replace(/[$\s]/g, '')
  // Formato estadounidense (coma miles, punto decimales) o colombiano (punto miles, coma decimales)
  if (/,\d{2}$/.test(clean)) return Number(clean.replace(/\./g, '').replace(',', '.'))
  return Number(clean.replace(/,/g, ''))
}

/** Agrupa los fragmentos de una página en líneas (misma altura, con tolerancia) ordenadas de arriba abajo. */
function toLines(items: TextItem[]): TextItem[][] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: TextItem[][] = []
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l[0].y - it.y) <= 2)
    if (line) line.push(it)
    else lines.push([it])
  }
  for (const l of lines) l.sort((a, b) => a.x - b.x)
  return lines.sort((a, b) => b[0].y - a[0].y)
}

export function parseDaviviendaStatement(pages: TextItem[][]): ParsedStatement {
  const all = pages.flat()
  const text = all.map((i) => i.str).join(' ')
  const period = text.match(/INFORME DEL MES:\s*([A-ZÁÉÍÓÚ]+)\s*\/\s*(\d{4})/i)
  if (!period) throw new Error('No reconozco este extracto. Por ahora se admite el PDF de cuenta de ahorros de Davivienda.')
  const month = MONTHS.indexOf(normalize(period[1]).toUpperCase()) + 1
  const year = Number(period[2])
  if (month < 1) throw new Error('No pude leer el mes del extracto')

  // Titular: la línea siguiente a "Apreciado Cliente"
  let holder: string | null = null
  const firstPage = toLines(pages[0] ?? [])
  const idx = firstPage.findIndex((l) => /Apreciado Cliente/i.test(l.map((i) => i.str).join(' ')))
  if (idx >= 0 && firstPage[idx + 1]) holder = firstPage[idx + 1].map((i) => i.str).join(' ').trim() || null

  const movements: StatementMovement[] = []
  const seen = new Map<string, number>()
  for (const page of pages) {
    let last: { mov: StatementMovement; descX: number } | null = null
    for (const line of toLines(page)) {
      const [d, mm, amt, ...rest] = line
      const isMovement = line.length >= 5 && /^\d{1,2}$/.test(d.str.trim()) && /^\d{1,2}$/.test(mm.str.trim()) && AMOUNT_RE.test(amt.str.trim())
      if (!isMovement) {
        // Línea de continuación de la descripción (p. ej. el número de la llave Bre-B)
        if (last && line.length === 1 && Math.abs(line[0].x - last.descX) <= 6) {
          last.mov.description = `${last.mov.description} ${line[0].str.trim()}`.slice(0, 140)
        } else {
          last = null
        }
        continue
      }
      const am = amt.str.trim().match(AMOUNT_RE)!
      let sign = am[2]
      let i = 0
      if (!sign && /^[+-]$/.test(rest[0]?.str.trim() ?? '')) { sign = rest[0].str.trim(); i = 1 }
      const doc = /^\d{1,8}$/.test(rest[i]?.str.trim() ?? '') ? rest[i++].str.trim() : ''
      const descParts: TextItem[] = []
      const officeParts: TextItem[] = []
      for (const it of rest.slice(i)) {
        const prev = descParts[descParts.length - 1]
        if (!descParts.length || (prev && it.x <= prev.x + prev.w + 8 && !officeParts.length)) descParts.push(it)
        else officeParts.push(it)
      }
      const description = descParts.map((p) => p.str.trim()).join(' ').replace(/\s+/g, ' ')
      const office = officeParts.map((p) => p.str.trim()).join(' ')
      const day = Number(d.str), mon = Number(mm.str)
      const y = mon > month ? year - 1 : year // extracto de enero con movimientos de diciembre
      const date = `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const amount = parseStatementAmount(am[1])
      const kind = sign === '+' ? 'income' : 'expense'
      const { category, payment_method } = categorize(description, office)
      const base = `dav:${date}:${doc}:${amount}:${kind}`
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      const ownTransfer = /DESCUENTO POR TRANSFERENCIA DE FONDOS/i.test(description) ||
        (!!holder && /TRANSFERENCIA|LLAVE/i.test(description) && normalize(description).includes(normalize(holder)))
      const mov: StatementMovement = {
        date, amount, kind, description, doc, office, category, payment_method, ownTransfer,
        import_ref: n > 1 ? `${base}:${n}` : base,
      }
      if (/GRAVAMEN|4X1000|4 X 1000/i.test(description)) mov.category = 'Otros'
      movements.push(mov)
      last = { mov, descX: descParts[0]?.x ?? 0 }
    }
  }
  return { bank: 'Davivienda', holder, year, month, movements }
}
