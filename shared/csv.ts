// Lector de CSV sin dependencias (también usado en pruebas).
import type { Cell } from './sheet'

/** CSV simple con comillas; detecta ; o , como separador y convierte números con formato colombiano. */
export function parseCsv(text: string): Cell[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: Cell[][] = []
  let row: string[] = [], cur = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur); rows.push(row.map(toCell)); row = []; cur = ''
    } else cur += ch
  }
  if (cur || row.length) { row.push(cur); rows.push(row.map(toCell)) }
  return rows
}

function toCell(v: string): Cell {
  const t = v.trim()
  if (!t) return null
  const n = t.replace(/[$\s]/g, '')
  if (/^-?[\d.]+,\d+$/.test(n)) return Number(n.replace(/\./g, '').replace(',', '.'))
  if (/^-?\d{1,3}(\.\d{3})+$/.test(n)) return Number(n.replace(/\./g, ''))
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) return Number(n.replace(/,/g, ''))
  if (/^-?\d+(\.\d+)?$/.test(n)) return Number(n)
  return t
}
