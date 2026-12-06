import { useState, type FormEvent } from 'react'
import type { Category, Expense, PaymentMethod } from '../../shared/types'
import { PAYMENT_METHODS } from '../../shared/types'
import { parseAmount, todayISO } from '../lib/format'

export interface ExpenseInput {
  amount: number
  category_id: string
  date: string
  description: string
  payment_method: PaymentMethod
}

/** Formulario de gasto optimizado para móvil: teclado numérico, categorías con icono y fecha de hoy por defecto. */
export function ExpenseForm({ categories, initial, onSubmit, onDelete, submitLabel = 'Guardar gasto' }: {
  categories: Category[]
  initial?: Expense
  onSubmit: (data: ExpenseInput) => Promise<void>
  onDelete?: () => Promise<void>
  submitLabel?: string
}) {
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? '')
  const [date, setDate] = useState(initial?.date ?? todayISO())
  const [description, setDescription] = useState(initial?.description ?? '')
  const [method, setMethod] = useState<PaymentMethod>(initial?.payment_method ?? 'efectivo')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) return setError('Escribe un monto mayor que 0')
    if (!categoryId) return setError('Elige una categoría')
    setError('')
    setBusy(true)
    try {
      await onSubmit({ amount: value, category_id: categoryId, date, description: description.trim(), payment_method: method })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="amount" className="label">Monto</label>
        <input id="amount" name="amount" className="input text-3xl font-bold tabular-nums" inputMode="decimal" autoComplete="off"
          placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={!initial} enterKeyHint="done" />
      </div>

      <fieldset>
        <legend className="label">Categoría</legend>
        <div className="grid grid-cols-4 gap-2" role="radiogroup">
          {categories.map((c) => {
            const active = c.id === categoryId
            return (
              <button type="button" key={c.id} role="radio" aria-checked={active} onClick={() => setCategoryId(c.id)}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] font-medium leading-tight transition ${
                  active ? 'border-brand-600 bg-brand-50 text-brand-700 ring-2 ring-brand-100' : 'border-black/10 bg-white text-ink-2'}`}>
                <span className="text-2xl" aria-hidden>{c.icon}</span>
                <span className="line-clamp-1 w-full text-center">{c.name}</span>
              </button>
            )
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">Método de pago</legend>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((p) => (
            <button type="button" key={p.value} aria-pressed={method === p.value} onClick={() => setMethod(p.value)}
              className={`chip ${method === p.value ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-black/10 bg-white text-ink-2'}`}>
              <span aria-hidden>{p.icon}</span>{p.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="date" className="label">Fecha</label>
          <input id="date" type="date" className="input" value={date} max="2100-12-31" onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="desc" className="label">Descripción</label>
          <input id="desc" className="input" maxLength={140} placeholder="Opcional" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}

      <div className="flex gap-2">
        {onDelete && (
          <button type="button" className="btn-ghost text-bad" disabled={busy}
            onClick={async () => { if (confirm('¿Eliminar este gasto?')) { setBusy(true); try { await onDelete() } finally { setBusy(false) } } }}>
            Eliminar
          </button>
        )}
        <button type="submit" className="btn-primary flex-1" disabled={busy}>{busy ? 'Guardando…' : submitLabel}</button>
      </div>
    </form>
  )
}
