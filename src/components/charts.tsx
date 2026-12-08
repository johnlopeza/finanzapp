// Gráficos ligeros en HTML/SVG (sin dependencias). Marcas finas, extremos redondeados,
// etiquetas directas selectivas y tooltip al pasar el dedo/ratón.
import { useState } from 'react'
import type { CategorySummary } from '../../shared/types'
import { formatMoney } from '../lib/format'

/** Distribución por categoría: barras horizontales ordenadas (lectura de magnitud precisa, mejor que un donut). */
export function CategoryBars({ items, total, currency }: { items: CategorySummary[]; total: number; currency: string }) {
  const data = items.filter((i) => i.spent > 0)
  if (!data.length) return <p className="py-6 text-center text-sm text-ink-2">Aún no hay gastos este mes.</p>
  const max = Math.max(...data.map((d) => d.spent))
  return (
    <ul className="space-y-3" aria-label="Gasto por categoría">
      {data.map((d) => {
        const share = total > 0 ? d.spent / total : 0
        return (
          <li key={d.category.id} title={`${d.category.name}: ${formatMoney(d.spent, currency)} (${Math.round(share * 100)} % del total)`}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                <span aria-hidden>{d.category.icon}</span><span className="truncate">{d.category.name}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{formatMoney(d.spent, currency)}</span>
                <span className="ml-1.5 text-xs text-ink-2">{Math.round(share * 100)} %</span>
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-black/5">
              <div className="h-full rounded-r-[4px] rounded-l-full" style={{ width: `${Math.max(2, (d.spent / max) * 100)}%`, backgroundColor: d.category.color }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Gasto diario del mes: columnas con tooltip; una sola serie, así que no lleva leyenda. */
export function DailyBars({ data, currency }: { data: { day: number; amount: number }[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.amount))
  const W = 310, H = 120, gap = 2
  const bw = (W - gap * (data.length - 1)) / data.length
  const h = hover !== null ? data[hover] : null
  return (
    <div className="relative">
      <div className="mb-1 h-5 text-xs text-ink-2" aria-live="polite">
        {h ? <><span className="font-semibold text-ink">{`Día ${h.day}`}:</span> {formatMoney(h.amount, currency)}</> : `Máximo diario: ${formatMoney(max === 1 && !data.some((d) => d.amount) ? 0 : max, currency)}`}
      </div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="w-full" role="img" aria-label="Gasto por día del mes" onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="currentColor" className="text-black/10" />
        {data.map((d, i) => {
          const bh = d.amount > 0 ? Math.max(3, (d.amount / max) * (H - 4)) : 0
          const x = i * (bw + gap)
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={x - gap / 2} y={0} width={bw + gap} height={H} fill="transparent" />
              {bh > 0 && <rect x={x} y={H - bh} width={bw} height={bh} rx={Math.min(3, bw / 2)} className={hover === i ? 'fill-brand-700' : 'fill-brand-500'} />}
              {(d.day === 1 || d.day % 5 === 0) && (
                <text x={x + bw / 2} y={H + 12} textAnchor="middle" className="fill-ink-2 text-[9px]">{d.day}</text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Tendencia mensual: columnas de gasto con marca del ingreso de cada mes. */
export function MonthlyTrend({ data, currency }: { data: { label: string; spent: number; income: number }[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.flatMap((d) => [d.spent, d.income]))
  const h = hover !== null ? data[hover] : data[data.length - 1]
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-[#257de0]" />Gastos</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-3 bg-ink" />Ingresos</span>
      </div>
      {h && <p className="mb-2 text-xs text-ink-2" aria-live="polite"><b className="text-ink">{h.label}:</b> gastos {formatMoney(h.spent, currency)} · ingresos {formatMoney(h.income, currency)}</p>}
      <div className="flex h-36 items-end gap-2 border-b border-black/10" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <button key={d.label} className="relative flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}
            aria-label={`${d.label}: gastos ${formatMoney(d.spent, currency)}, ingresos ${formatMoney(d.income, currency)}`}>
            {d.income > 0 && <span className="absolute inset-x-0 h-0.5 bg-ink" style={{ bottom: `${(d.income / max) * 100}%` }} />}
            <span className={`mx-auto w-full max-w-10 rounded-t-[4px] ${hover === i ? 'bg-[#1a5fb0]' : 'bg-[#257de0]'}`} style={{ height: `${(d.spent / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-2 text-center text-[11px] text-ink-2">
        {data.map((d) => <span key={d.label} className="flex-1">{d.label.slice(0, 3)}</span>)}
      </div>
    </div>
  )
}
