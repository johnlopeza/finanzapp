// Lector de hojas de planificación tipo "Categoría | Descripción | Enero | Febrero | …".
// Toma por defecto la ÚLTIMA columna con datos (lo más reciente) y agrupa por categoría.

export type Cell = string | number | boolean | Date | null | undefined

export interface SheetColumn {
  index: number
  label: string
  filled: number
}

export interface SheetItem {
  group: string
  description: string
  amount: number
}

export interface SheetAnalysis {
  headerRow: number
  columns: SheetColumn[]
  /** Columna sugerida: la última con datos numéricos. */
  defaultColumn: number | null
  /** Índices de las columnas de texto (categoría y descripción). */
  groupCol: number
  descCol: number
}

const isNum = (v: Cell): v is number => typeof v === 'number' && Number.isFinite(v)
const isText = (v: Cell) => typeof v === 'string' && v.trim() !== ''

/** Detecta la fila de encabezados, las columnas de texto y las columnas numéricas (meses). */
export function analyzeSheet(rows: Cell[][]): SheetAnalysis | null {
  const headerRow = rows.findIndex((r, i) => {
    const texts = r.filter(isText).length
    // El encabezado tiene varios textos y debajo hay filas con números
    return texts >= 3 && rows.slice(i + 1, i + 15).some((n) => n.some(isNum))
  })
  if (headerRow < 0) return null
  const header = rows[headerRow]
  const body = rows.slice(headerRow + 1)
  const width = Math.max(header.length, ...body.map((r) => r.length))
  const columns: SheetColumn[] = []
  for (let c = 0; c < width; c++) {
    const filled = body.filter((r) => isNum(r[c]) && r[c] !== 0).length
    if (filled > 0) columns.push({ index: c, label: String(header[c] ?? `Columna ${c + 1}`).trim() || `Columna ${c + 1}`, filled })
  }
  const textCols = Array.from({ length: Math.min(width, 4) }, (_, c) => c).filter((c) => body.filter((r) => isText(r[c])).length >= 2)
  const numericCols = columns.filter((c) => !textCols.includes(c.index))
  if (!numericCols.length) return null
  const descCol = textCols.length >= 2 ? textCols[1] : textCols[0] ?? 0
  const groupCol = textCols.length >= 2 ? textCols[0] : descCol
  return {
    headerRow,
    columns: numericCols,
    // Última columna "real": ignora columnas sueltas con muy pocos datos al final de la hoja
    defaultColumn: [...numericCols].reverse().find((c) => c.filled >= Math.max(2, Math.ceil(Math.max(...numericCols.map((n) => n.filled)) * 0.3)))?.index
      ?? numericCols[numericCols.length - 1].index,
    groupCol,
    descCol,
  }
}

/** Filas con monto > 0 en la columna elegida. La categoría se arrastra hacia abajo (celdas combinadas). */
export function extractItems(rows: Cell[][], a: SheetAnalysis, column: number): SheetItem[] {
  const items: SheetItem[] = []
  let group = ''
  for (const r of rows.slice(a.headerRow + 1)) {
    if (isText(r[a.groupCol])) group = String(r[a.groupCol]).trim()
    const description = isText(r[a.descCol]) ? String(r[a.descCol]).trim() : ''
    const v = r[column]
    if (!description || !isNum(v) || v <= 0) continue
    // Fila de totales sin descripción → ya filtrada; "Total" explícito también se omite
    if (/^total/i.test(description)) continue
    items.push({ group: group || 'Otros', description, amount: Math.round(v * 100) / 100 })
  }
  return items
}

export function groupTotals(items: SheetItem[]): { group: string; total: number; count: number }[] {
  const m = new Map<string, { total: number; count: number }>()
  for (const it of items) {
    const g = m.get(it.group) ?? { total: 0, count: 0 }
    g.total = Math.round((g.total + it.amount) * 100) / 100
    g.count++
    m.set(it.group, g)
  }
  return [...m.entries()].map(([group, v]) => ({ group, ...v }))
}
