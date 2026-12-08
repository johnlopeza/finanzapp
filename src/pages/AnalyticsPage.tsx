import { shiftMonth, shiftRange } from '../../shared/finance'
import type { MonthSummary } from '../../shared/types'
import { PAYMENT_METHODS } from '../../shared/types'
import { useApp, useAsync } from '../context/AppContext'
import { api } from '../lib/api'
import { formatMoney, monthLabel, periodLabel, periodName } from '../lib/format'
import { Header } from '../components/Header'
import { CategoryBars, DailyBars, MonthlyTrend } from '../components/charts'
import { ErrorBox, Loading } from '../components/States'

/** Analítica: distribución por categoría, gasto diario, tendencia de 6 meses e "fugas" de dinero. */
export function AnalyticsPage() {
  const { currency, period } = useApp()
  const cur = currency
  const { data, error, loading } = useAsync(async () => {
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(period.year, period.month, i - 5))
    const summaries = await Promise.all(months.map((m, i) => api.summary(m.year, m.month, shiftRange(period.from, period.to, i - 5))))
    const expenses = await api.expenses({ from: period.from, to: period.to })
    return { summaries, expenses }
  }, [period.year, period.month, period.from, period.to])

  if (error) return <><Header title="Análisis" /><ErrorBox message={error} /></>
  if (loading && !data) return <><Header title="Análisis" /><Loading /></>
  if (!data) return null

  const s: MonthSummary = data.summaries[5]
  const prev = data.summaries[4]
  const delta = prev.spent > 0 ? (s.spent - prev.spent) / prev.spent : null
  const variable = s.byCategory.filter((c) => c.category.type === 'variable').reduce((a, c) => a + c.spent, 0)
  const fixed = s.spent - variable
  const byMethod = PAYMENT_METHODS.map((p) => ({ ...p, amount: data.expenses.filter((e) => e.payment_method === p.value).reduce((a, e) => a + e.amount, 0) }))
    .filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount)
  const smallCount = data.expenses.filter((e) => e.amount <= (s.spent / Math.max(1, data.expenses.length)) * 0.5).length

  // "Fugas": categorías que crecieron más de un 20 % frente al mes anterior
  const leaks = s.byCategory
    .map((c) => ({ c, before: prev.byCategory.find((p) => p.category.id === c.category.id)?.spent ?? 0 }))
    .filter(({ c, before }) => c.spent > 0 && before > 0 && c.spent > before * 1.2)
    .sort((a, b) => (b.c.spent - b.before) - (a.c.spent - a.before))

  return (
    <>
      <Header title="Análisis" />
      <div className="mx-auto grid max-w-3xl gap-4 px-4 py-4 md:grid-cols-2">
        <section className="card p-4 md:col-span-2">
          <h2 className="font-bold">Resumen de {periodName(period)}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Stat label="Total gastado" value={formatMoney(s.spent, cur)} />
            <Stat label="vs. periodo anterior" value={delta === null ? '—' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta * 100))} %`}
              tone={delta === null ? undefined : delta > 0 ? 'text-bad' : 'text-good'} />
            <Stat label="Gastos fijos" value={formatMoney(fixed, cur)} />
            <Stat label="Gastos variables" value={formatMoney(variable, cur)} />
          </dl>
        </section>

        <section className="card p-4 md:col-span-2" aria-label="Distribución por categoría">
          <h2 className="mb-3 font-bold">¿En qué se va tu dinero?</h2>
          <CategoryBars items={s.byCategory} total={s.spent} currency={cur} />
        </section>

        <section className="card p-4" aria-label="Gasto diario">
          <h2 className="mb-2 font-bold">Gasto por día</h2>
          <DailyBars data={s.daily} currency={cur} />
        </section>

        <section className="card p-4" aria-label="Tendencia">
          <h2 className="mb-2 font-bold">Últimos 6 meses</h2>
          <MonthlyTrend currency={cur} data={data.summaries.map((m) => ({ label: period.custom ? periodLabel(m) : monthLabel(m.year, m.month), spent: m.spent, income: m.income }))} />
        </section>

        <section className="card p-4 md:col-span-2" aria-label="Posibles fugas de dinero">
          <h2 className="mb-2 font-bold">🔎 Posibles fugas de dinero</h2>
          <ul className="space-y-2 text-sm">
            {leaks.map(({ c, before }) => (
              <li key={c.category.id} className="rounded-xl bg-warn/10 p-3">
                <b>{c.category.icon} {c.category.name}</b> subió de {formatMoney(before, cur)} a {formatMoney(c.spent, cur)} (+{Math.round((c.spent / before - 1) * 100)} %).
              </li>
            ))}
            {s.byCategory.filter((c) => c.status === 'over').map((c) => (
              <li key={`o-${c.category.id}`} className="rounded-xl bg-bad/10 p-3">
                <b>{c.category.icon} {c.category.name}</b> superó su presupuesto por {formatMoney(-(c.remaining ?? 0), cur)}.
              </li>
            ))}
            {smallCount >= 5 && (
              <li className="rounded-xl bg-black/5 p-3">Hiciste <b>{smallCount} gastos pequeños</b> este mes. Los "gastos hormiga" suman más de lo que parece.</li>
            )}
            {!leaks.length && !s.byCategory.some((c) => c.status === 'over') && smallCount < 5 && (
              <li className="rounded-xl bg-good/10 p-3">No detectamos fugas importantes este mes. ¡Bien hecho!</li>
            )}
          </ul>
        </section>

        {byMethod.length > 0 && (
          <section className="card p-4 md:col-span-2" aria-label="Por método de pago">
            <h2 className="mb-2 font-bold">Por método de pago</h2>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-black/5">
                {byMethod.map((p) => (
                  <tr key={p.value}><td className="py-2">{p.icon} {p.label}</td><td className="py-2 text-right font-semibold tabular-nums">{formatMoney(p.amount, cur)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-black/[0.03] p-3">
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className={`font-bold tabular-nums ${tone ?? ''}`}>{value}</dd>
    </div>
  )
}
