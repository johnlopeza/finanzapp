import { useState, type FormEvent } from 'react'
import { useApp } from '../context/AppContext'
import { api } from '../lib/api'
import { parseAmount, todayISO } from '../lib/format'
import { ExpenseForm } from './ExpenseForm'
import { Sheet } from './Sheet'
import { useToast } from './Toast'

/** Registro rápido de gastos e ingresos, accesible desde el botón "+" de la navegación. */
export function QuickAdd() {
  const { quickAdd, closeQuickAdd, openQuickAdd, categories, refresh } = useApp()
  const toast = useToast()
  return (
    <Sheet open={quickAdd.open} onClose={closeQuickAdd} title={quickAdd.kind === 'expense' ? 'Nuevo gasto' : 'Nuevo ingreso'}>
      <div className="mb-4 grid grid-cols-2 rounded-xl bg-black/5 p-1 text-sm font-semibold" role="tablist">
        {(['expense', 'income'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={quickAdd.kind === k} onClick={() => openQuickAdd(k)}
            className={`rounded-lg py-2 ${quickAdd.kind === k ? 'bg-white shadow-sm' : 'text-ink-2'}`}>
            {k === 'expense' ? 'Gasto' : 'Ingreso'}
          </button>
        ))}
      </div>
      {quickAdd.kind === 'expense' ? (
        <ExpenseForm categories={categories} onSubmit={async (data) => {
          await api.createExpense(data)
          refresh(); closeQuickAdd(); toast('Gasto registrado ✓')
        }} />
      ) : (
        <IncomeForm onDone={() => { refresh(); closeQuickAdd(); toast('Ingreso registrado ✓') }} />
      )}
    </Sheet>
  )
}

function IncomeForm({ onDone }: { onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) return setError('Escribe un monto mayor que 0')
    setBusy(true)
    try {
      await api.createIncome({ amount: value, date, description: description.trim() })
      onDone()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="inc-amount" className="label">Monto</label>
        <input id="inc-amount" className="input text-3xl font-bold" inputMode="decimal" placeholder="0" autoFocus
          value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="inc-date" className="label">Fecha</label>
          <input id="inc-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label htmlFor="inc-desc" className="label">Descripción</label>
          <input id="inc-desc" className="input" placeholder="Salario, freelance…" maxLength={140} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar ingreso'}</button>
    </form>
  )
}
