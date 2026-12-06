import type { BudgetStatus } from '../../shared/types'

export const STATUS_META: Record<BudgetStatus, { label: string; icon: string; text: string; bg: string; bar: string }> = {
  ok: { label: 'En orden', icon: '●', text: 'text-good', bg: 'bg-good/10', bar: 'bg-good' },
  warning: { label: 'Cerca del límite', icon: '▲', text: 'text-warn', bg: 'bg-warn/10', bar: 'bg-warn' },
  over: { label: 'Excedido', icon: '✕', text: 'text-bad', bg: 'bg-bad/10', bar: 'bg-bad' },
  none: { label: 'Sin presupuesto', icon: '○', text: 'text-ink-2', bg: 'bg-black/5', bar: 'bg-ink-2' },
}

/** Semáforo con icono + texto (nunca solo color). */
export function StatusBadge({ status }: { status: BudgetStatus }) {
  const m = STATUS_META[status]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${m.text} ${m.bg}`} data-status={status}>
      <span aria-hidden>{m.icon}</span>{m.label}
    </span>
  )
}

export function ProgressBar({ value, status, label }: { value: number; status: BudgetStatus; label: string }) {
  const width = Math.min(100, Math.max(0, value * 100))
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/5" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className={`h-full rounded-full ${STATUS_META[status].bar} transition-all`} style={{ width: `${width}%` }} />
    </div>
  )
}
