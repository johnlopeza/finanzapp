import { useState } from 'react'
import type { CategorySummary } from '../../shared/types'
import { shiftMonth } from '../../shared/finance'
import { useApp, useAsync } from '../context/AppContext'
import { api } from '../lib/api'
import { formatMoney, monthName, parseAmount, pct, periodName } from '../lib/format'
import { Header } from '../components/Header'
import { ProgressBar, StatusBadge } from '../components/StatusBadge'
import { Sheet } from '../components/Sheet'
import { ErrorBox, Loading } from '../components/States'
import { useToast } from '../components/Toast'

/** Planificador: límites por categoría con semáforo verde/amarillo/rojo. */
export function BudgetsPage() {
  const { currency, period, refresh } = useApp()
  const toast = useToast()
  const { data: s, error, loading } = useAsync(() => api.summary(period.year, period.month, period), [period.year, period.month, period.from, period.to])
  const { data: budgets } = useAsync(() => api.budgets(period.year, period.month), [period.year, period.month])
  const [editing, setEditing] = useState<CategorySummary | null>(null)
  const cur = currency

  async function copyPrevious() {
    const prev = shiftMonth(period.year, period.month, -1)
    const { copied } = await api.copyBudgets({ from_year: prev.year, from_month: prev.month, to_year: period.year, to_month: period.month })
    refresh()
    toast(copied ? `Se copiaron ${copied} presupuestos de ${monthName(prev.month)}` : `No hay presupuestos nuevos para copiar de ${monthName(prev.month)}`)
  }

  const budgeted = s?.byCategory.filter((c) => c.limit !== null) ?? []
  const unbudgeted = s?.byCategory.filter((c) => c.limit === null) ?? []

  return (
    <>
      <Header title="Presupuesto" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {error && <ErrorBox message={error} />}
        {loading && !s ? <Loading /> : s && (
          <>
            <section className="card p-4" aria-label="Total del presupuesto">
              <h2 className="font-bold">Presupuesto de {periodName(period)}</h2>
              <p className="text-sm tabular-nums text-ink-2">{formatMoney(s.budgetTotal - s.budgetRemaining, cur)} gastados de {formatMoney(s.budgetTotal, cur)}</p>
              {s.budgetTotal > 0 ? (
                <>
                  <div className="my-3"><ProgressBar value={(s.budgetTotal - s.budgetRemaining) / s.budgetTotal} label="Presupuesto total consumido"
                    status={s.budgetRemaining < 0 ? 'over' : (s.budgetTotal - s.budgetRemaining) / s.budgetTotal >= 0.8 ? 'warning' : 'ok'} /></div>
                  <p className="text-sm text-ink-2">
                    {s.budgetRemaining >= 0 ? <>Te quedan <b className="text-ink">{formatMoney(s.budgetRemaining, cur)}</b> por gastar.</>
                      : <>Te pasaste por <b className="text-bad">{formatMoney(-s.budgetRemaining, cur)}</b>.</>}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-sm text-ink-2">Aún no defines límites para este mes. Toca una categoría para asignarle uno.</p>
              )}
              <button className="btn-ghost mt-3 w-full text-sm" onClick={copyPrevious}>⧉ Copiar presupuesto del periodo anterior</button>
            </section>

            <ul className="flex flex-wrap gap-x-4 gap-y-2 px-1 text-xs text-ink-2" aria-label="Leyenda del semáforo">
              <li className="flex items-center gap-1.5"><StatusBadge status="ok" />&lt; 80 %</li>
              <li className="flex items-center gap-1.5"><StatusBadge status="warning" />80–100 %</li>
              <li className="flex items-center gap-1.5"><StatusBadge status="over" />&gt; 100 %</li>
            </ul>

            {budgeted.length > 0 && (
              <section className="card divide-y divide-black/5" aria-label="Categorías con presupuesto">
                {budgeted.map((c) => (
                  <button key={c.category.id} className="block w-full p-4 text-left hover:bg-black/[0.02]" onClick={() => setEditing(c)} data-testid="budget-row">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-semibold"><span className="text-xl" aria-hidden>{c.category.icon}</span>{c.category.name}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    <ProgressBar value={c.percent === Infinity ? 1 : c.percent ?? 0} status={c.status} label={`Consumo de ${c.category.name}`} />
                    <div className="mt-1.5 flex justify-between text-xs tabular-nums text-ink-2">
                      <span>{formatMoney(c.spent, cur)} de {formatMoney(c.limit!, cur)} ({pct(c.percent)})</span>
                      <span className={c.remaining! < 0 ? 'font-semibold text-bad' : ''}>
                        {c.remaining! >= 0 ? `Quedan ${formatMoney(c.remaining!, cur)}` : `Excedido ${formatMoney(-c.remaining!, cur)}`}
                      </span>
                    </div>
                  </button>
                ))}
              </section>
            )}

            {unbudgeted.length > 0 && (
              <section className="card" aria-label="Categorías sin presupuesto">
                <h3 className="px-4 pt-4 text-sm font-semibold text-ink-2">Sin límite asignado</h3>
                <div className="divide-y divide-black/5">
                  {unbudgeted.map((c) => (
                    <button key={c.category.id} className="flex w-full items-center justify-between p-4 text-left hover:bg-black/[0.02]" onClick={() => setEditing(c)}>
                      <span className="flex items-center gap-2"><span className="text-xl" aria-hidden>{c.category.icon}</span>{c.category.name}
                        <span className="text-xs text-ink-2">({c.category.type})</span></span>
                      <span className="text-sm text-ink-2">{c.spent > 0 && `${formatMoney(c.spent, cur)} · `}<span className="font-semibold text-brand-700">Asignar</span></span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `${editing.category.icon} ${editing.category.name}` : ''}>
        {editing && (
          <BudgetForm key={editing.category.id} summary={editing} currency={cur}
            onSave={async (limit) => {
              await api.setBudget({ category_id: editing.category.id, year: period.year, month: period.month, limit_amount: limit })
              setEditing(null); refresh(); toast('Presupuesto guardado')
            }}
            onRemove={editing.limit !== null ? async () => {
              const b = budgets?.find((x) => x.category_id === editing.category.id)
              if (b) await api.deleteBudget(b.id)
              setEditing(null); refresh(); toast('Límite eliminado')
            } : undefined} />
        )}
      </Sheet>
    </>
  )
}

function BudgetForm({ summary, currency, onSave, onRemove }: { summary: CategorySummary; currency: string; onSave: (n: number) => Promise<void>; onRemove?: () => Promise<void> }) {
  const [value, setValue] = useState(summary.limit !== null ? String(summary.limit) : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault()
      const n = parseAmount(value)
      if (!Number.isFinite(n) || n < 0) return setError('Escribe un monto válido')
      setBusy(true)
      try { await onSave(n) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
    }}>
      <p className="text-sm text-ink-2">Llevas <b className="text-ink">{formatMoney(summary.spent, currency)}</b> gastados en esta categoría este mes.</p>
      <div>
        <label htmlFor="limit" className="label">Límite mensual</label>
        <input id="limit" className="input text-2xl font-bold" inputMode="decimal" autoFocus placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
      <div className="flex gap-2">
        {onRemove && <button type="button" className="btn-ghost text-bad" disabled={busy} onClick={onRemove}>Quitar límite</button>}
        <button className="btn-primary flex-1" disabled={busy}>Guardar</button>
      </div>
    </form>
  )
}
