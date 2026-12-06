import { Link } from 'react-router-dom'
import { useMemo, useState } from 'react'
import type { Expense } from '../../shared/types'
import { monthRange, sum } from '../../shared/finance'
import { useApp, useAsync } from '../context/AppContext'
import { api } from '../lib/api'
import { formatDate, formatMoney } from '../lib/format'
import { Header } from '../components/Header'
import { ExpenseRow } from '../components/ExpenseRow'
import { ExpenseForm } from '../components/ExpenseForm'
import { Sheet } from '../components/Sheet'
import { ErrorBox, Loading } from '../components/States'
import { useToast } from '../components/Toast'

/** Historial filtrable por fecha, categoría y texto; agrupado por día. */
export function HistoryPage() {
  const { user, currency, period, categories, categoryById, refresh } = useApp()
  const toast = useToast()
  const range = monthRange(period.year, period.month)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Expense | null>(null)
  const f = from || range.from, t = to || range.to
  const { data, error, loading } = useAsync(() => api.expenses({ from: f, to: t, category_id: categoryId || undefined, q: q || undefined }), [f, t, categoryId, q])
  const cur = currency

  const groups = useMemo(() => {
    const m = new Map<string, Expense[]>()
    for (const e of data ?? []) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return [...m.entries()]
  }, [data])

  return (
    <>
      <Header title="Movimientos" right={<><Link to="/importar" className="rounded-full p-2 text-xl hover:bg-black/5" aria-label="Importar">📥</Link><Link to="/ajustes" className="rounded-full p-2 text-xl hover:bg-black/5" aria-label="Ajustes">⚙️</Link></>} />
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-4">
        <section className="card space-y-3 p-4" aria-label="Filtros">
          <input className="input" type="search" placeholder="🔍 Buscar por descripción" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-ink-2">Desde<input type="date" className="input mt-1" value={f} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="text-xs text-ink-2">Hasta<input type="date" className="input mt-1" value={t} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filtrar por categoría">
            <button onClick={() => setCategoryId('')} aria-pressed={!categoryId}
              className={`chip shrink-0 ${!categoryId ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-black/10 bg-white text-ink-2'}`}>Todas</button>
            {categories.map((c) => (
              <button key={c.id} onClick={() => setCategoryId(c.id === categoryId ? '' : c.id)} aria-pressed={c.id === categoryId}
                className={`chip shrink-0 ${c.id === categoryId ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-black/10 bg-white text-ink-2'}`}>
                <span aria-hidden>{c.icon}</span>{c.name}
              </button>
            ))}
          </div>
          {(from || to) && <button className="text-sm font-semibold text-brand-700" onClick={() => { setFrom(''); setTo('') }}>Volver al mes seleccionado</button>}
        </section>

        {error && <ErrorBox message={error} />}
        {loading && !data ? <Loading /> : data && (
          <>
            <p className="px-1 text-sm text-ink-2">{data.length} gastos · Total <b className="text-ink">{formatMoney(sum(data.map((e) => e.amount)), cur)}</b></p>
            {groups.length === 0 && <p className="card p-8 text-center text-sm text-ink-2">No hay gastos con estos filtros.</p>}
            {groups.map(([date, items]) => (
              <section key={date} className="card" aria-label={formatDate(date)}>
                <div className="flex justify-between px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-2">
                  <span>{formatDate(date)}</span><span className="tabular-nums">{formatMoney(sum(items.map((e) => e.amount)), cur)}</span>
                </div>
                <div className="divide-y divide-black/5 py-1">
                  {items.map((e) => <ExpenseRow key={e.id} expense={e} category={categoryById.get(e.category_id)} currency={cur} currentUserId={user!.id} onClick={() => setEditing(e)} />)}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Editar gasto">
        {editing && (
          <ExpenseForm key={editing.id} categories={categories} initial={editing} submitLabel="Guardar cambios"
            onSubmit={async (d) => { await api.updateExpense(editing.id, d); setEditing(null); refresh(); toast('Gasto actualizado') }}
            onDelete={async () => { await api.deleteExpense(editing.id); setEditing(null); refresh(); toast('Gasto eliminado') }} />
        )}
      </Sheet>
    </>
  )
}
