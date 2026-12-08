import { Link } from 'react-router-dom'
import { projectPeriodEnd } from '../../shared/finance'
import { useApp, useAsync } from '../context/AppContext'
import { api } from '../lib/api'
import { formatMoney, periodName, todayISO } from '../lib/format'
import { Header } from '../components/Header'
import { ExpenseRow } from '../components/ExpenseRow'
import { ProgressBar, StatusBadge } from '../components/StatusBadge'
import { Loading, ErrorBox } from '../components/States'

export function HomePage() {
  const { user, ledger, currency, period, categoryById, openQuickAdd } = useApp()
  const { data: s, error, loading } = useAsync(() => api.summary(period.year, period.month, period), [period.year, period.month, period.from, period.to])
  const cur = currency
  const title = ledger ? `Finanzas de ${ledger.name.split(' ')[0]}` : `Hola, ${user!.name.split(' ')[0]} 👋`

  if (error) return <><Header title={title} /><ErrorBox message={error} /></>
  if (loading && !s) return <><Header title={title} /><Loading /></>
  if (!s) return null

  const fixed = s.byCategory.filter((c) => c.category.type === 'fijo').reduce((a, c) => a + c.spent, 0)
  const projected = projectPeriodEnd(s.spent, s.from, s.to, todayISO(), fixed)
  const alerts = s.byCategory.filter((c) => c.status === 'over' || c.status === 'warning')

  return (
    <>
      <Header title={title} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {/* Resumen del mes */}
        <section className="card overflow-hidden" aria-label="Resumen del mes">
          <div className="bg-gradient-to-br from-brand-600 to-brand-700 p-5 text-white">
            <p className="text-sm opacity-90">Gastado en {periodName(period)}</p>
            <p className="text-4xl font-extrabold tabular-nums" data-testid="spent-total">{formatMoney(s.spent, cur)}</p>
            {projected > s.spent && <p className="mt-1 text-xs opacity-90">A este ritmo cerrarás el mes en {formatMoney(projected, cur)}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-px bg-black/5 text-center sm:grid-cols-4">
            <div className="bg-white p-3">
              <dt className="text-xs text-ink-2">Ingresos</dt>
              <dd className="font-bold tabular-nums text-good">{formatMoney(s.income, cur, true)}</dd>
            </div>
            <div className="bg-white p-3">
              <dt className="text-xs text-ink-2">Gastos</dt>
              <dd className="font-bold tabular-nums">{formatMoney(s.spent, cur, true)}</dd>
            </div>
            <div className="bg-white p-3">
              <dt className="text-xs text-ink-2">Presupuesto total</dt>
              <dd className="font-bold tabular-nums" data-testid="budget-total">{s.budgetTotal > 0 ? formatMoney(s.budgetTotal, cur, true) : '—'}</dd>
            </div>
            <div className="bg-white p-3">
              <dt className="text-xs text-ink-2">Presupuesto disp.</dt>
              <dd className={`font-bold tabular-nums ${s.budgetRemaining < 0 ? 'text-bad' : ''}`} data-testid="budget-remaining">
                {s.budgetTotal > 0 ? formatMoney(s.budgetRemaining, cur, true) : '—'}
              </dd>
            </div>
          </dl>
        </section>

        {/* Meta de ahorro */}
        <section className="card p-4" aria-label="Meta de ahorro">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-bold">🐷 Meta de ahorro</h2>
            {s.savingsGoal > 0
              ? <span className="text-sm tabular-nums text-ink-2">{formatMoney(Math.max(0, s.savings), cur)} / {formatMoney(s.savingsGoal, cur)}</span>
              : <Link to="/ajustes" className="text-sm font-semibold text-brand-700">Definir meta</Link>}
          </div>
          {s.savingsGoal > 0 ? (
            <>
              <ProgressBar value={s.savingsProgress} status={s.savingsProgress >= 1 ? 'ok' : s.savings < 0 ? 'over' : 'warning'} label="Progreso de la meta de ahorro" />
              <p className="mt-2 text-sm text-ink-2">
                {s.income === 0 ? 'Registra tus ingresos del periodo para calcular tu ahorro.'
                  : s.savingsProgress >= 1 ? '¡Meta cumplida! Sigue así. 🎉'
                  : s.savings < 0 ? `Estás gastando ${formatMoney(-s.savings, cur)} más de lo que ingresas.`
                  : `Te faltan ${formatMoney(s.savingsGoal - s.savings, cur)} para tu meta (${Math.round(s.savingsProgress * 100)} %).`}
              </p>
            </>
          ) : <p className="text-sm text-ink-2">Ponte una meta mensual y te mostraremos tu avance.</p>}
        </section>

        {/* Alertas de presupuesto */}
        {alerts.length > 0 && (
          <section className="card p-4" aria-label="Alertas de presupuesto">
            <h2 className="mb-2 font-bold">🚦 Alertas de presupuesto</h2>
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.category.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{a.category.icon} {a.category.name}</span>
                  <StatusBadge status={a.status} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Últimos movimientos */}
        <section className="card" aria-label="Últimos movimientos">
          <div className="flex items-center justify-between px-4 pt-4">
            <h2 className="font-bold">Últimos movimientos</h2>
            <Link to="/movimientos" className="text-sm font-semibold text-brand-700">Ver todo</Link>
          </div>
          {s.recent.length ? (
            <div className="divide-y divide-black/5 py-1">
              {s.recent.map((e) => <ExpenseRow key={e.id} expense={e} category={categoryById.get(e.category_id)} currency={cur} currentUserId={user!.id} />)}
            </div>
          ) : (
            <div className="p-6 text-center">
              <p className="text-sm text-ink-2">No hay gastos registrados este mes.</p>
              <button className="btn-primary mt-3" onClick={() => openQuickAdd('expense')}>Registrar mi primer gasto</button>
            </div>
          )}
        </section>
        <button className="btn-ghost w-full" onClick={() => openQuickAdd('income')}>＋ Registrar ingreso</button>
      </div>
    </>
  )
}
