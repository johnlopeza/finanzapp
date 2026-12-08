const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const fmtCache = new Map<string, Intl.NumberFormat>()
export function formatMoney(amount: number, currency = 'COP', compact = false): string {
  const key = `${currency}-${compact}`
  let f = fmtCache.get(key)
  if (!f) {
    const noDecimals = ['COP', 'CLP', 'ARS'].includes(currency)
    f = new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency,
      maximumFractionDigits: compact ? 1 : noDecimals ? 0 : 2,
      minimumFractionDigits: 0,
      notation: compact ? 'compact' : 'standard',
    })
    fmtCache.set(key, f)
  }
  return f.format(amount)
}

export const monthName = (m: number) => MONTHS[m - 1]
export const monthLabel = (y: number, m: number) => `${monthName(m)[0].toUpperCase()}${monthName(m).slice(1)} ${y}`

export function todayISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatDate(iso: string): string {
  const today = todayISO()
  const y = new Date(); y.setDate(y.getDate() - 1)
  if (iso === today) return 'Hoy'
  if (iso === todayISO(y)) return 'Ayer'
  const [yy, mm, dd] = iso.split('-').map(Number)
  const sameYear = yy === new Date().getFullYear()
  return `${dd} ${monthName(mm).slice(0, 3)}${sameYear ? '' : ` ${yy}`}`
}

export const pct = (v: number | null) => (v === null ? '—' : v === Infinity ? '∞' : `${Math.round(v * 100)} %`)

/** Convierte lo que escribe el usuario ("12.500", "12500,5") a número. */
export function parseAmount(input: string): number {
  const clean = input.replace(/[^\d.,]/g, '')
  if (!clean) return NaN
  // Si hay coma, se toma como separador decimal y los puntos como miles.
  if (clean.includes(',')) return Number(clean.replace(/\./g, '').replace(',', '.'))
  // Solo puntos: si hay más de uno o el último grupo tiene 3 dígitos, son separadores de miles.
  const parts = clean.split('.')
  if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) return Number(parts.join(''))
  return Number(clean)
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const isCalendarMonth = (from: string, to: string) =>
  from.slice(8) === '01' && from.slice(0, 7) === to.slice(0, 7) && new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate() === Number(to.slice(8))
/** "Diciembre 2026" si es el mes calendario; si no, "25 nov – 24 dic". */
export function periodLabel(p: { year: number; month: number; from: string; to: string }): string {
  if (isCalendarMonth(p.from, p.to)) return monthLabel(p.year, p.month)
  const d = (iso: string) => `${Number(iso.slice(8))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]}`
  return `${d(p.from)} – ${d(p.to)}${p.from.slice(0, 4) !== p.to.slice(0, 4) ? ` ${p.to.slice(0, 4)}` : ''}`
}
/** "diciembre" o "el periodo 25 nov – 24 dic" para textos. */
export function periodName(p: { year: number; month: number; from: string; to: string }): string {
  return isCalendarMonth(p.from, p.to) ? monthName(p.month) : periodLabel(p)
}
