import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Category, CategoryType } from '../../shared/types'
import { CATEGORY_COLORS } from '../../shared/finance'
import { useApp } from '../context/AppContext'
import { api } from '../lib/api'
import { parseAmount } from '../lib/format'
import { Header } from '../components/Header'
import { Sheet } from '../components/Sheet'
import { SharingSection } from '../components/SharingSection'
import { useToast } from '../components/Toast'

const CURRENCIES = ['COP', 'USD', 'EUR', 'MXN', 'ARS', 'CLP', 'PEN']
const ICONS = ['🏠', '🛒', '🚌', '💡', '🍔', '💊', '🎬', '💳', '📦', '🎓', '👕', '🐶', '✈️', '🎁', '📱', '⛽', '🏋️', '👶', '☕', '💼']

export function SettingsPage() {
  const { user, ledger, setUser, logout, categories, reloadCategories, refresh } = useApp()
  const toast = useToast()
  const [name, setName] = useState(user!.name)
  const [currency, setCurrency] = useState(user!.currency)
  const [startDay, setStartDay] = useState(user!.period_start_day ?? 1)
  const [goal, setGoal] = useState(user!.monthly_savings_goal ? String(user!.monthly_savings_goal) : '')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Category | 'new' | null>(null)

  return (
    <>
      <Header title="Ajustes" showMonth={false} right={<span />} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <form className="card space-y-4 p-4" onSubmit={async (e) => {
          e.preventDefault()
          const g = goal ? parseAmount(goal) : 0
          if (!Number.isFinite(g) || g < 0) return setError('Meta de ahorro inválida')
          try {
            setUser(await api.updateMe({ name, currency, monthly_savings_goal: g, period_start_day: startDay }))
            setError(''); refresh(); toast('Perfil actualizado')
          } catch (err) { setError((err as Error).message) }
        }}>
          <h2 className="font-bold">Perfil</h2>
          <p className="text-sm text-ink-2">{user!.email}</p>
          <div><label className="label" htmlFor="s-name">Nombre</label><input id="s-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label" htmlFor="s-cur">Moneda base</label>
              <select id="s-cur" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className="label" htmlFor="s-goal">Meta de ahorro mensual</label>
              <input id="s-goal" className="input" inputMode="decimal" placeholder="0" value={goal} onChange={(e) => setGoal(e.target.value)} /></div>
          </div>
          <div><label className="label" htmlFor="s-start">Mis periodos empiezan el día</label>
            <select id="s-start" className="input" value={startDay} onChange={(e) => setStartDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{d === 1 ? '1 (mes calendario)' : `${d} (del ${d} al ${d - 1} del mes siguiente)`}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink-2">Útil si te pagan, por ejemplo, el 25: verás del 25 al 24 y el presupuesto del mes en que termina.</p>
          </div>
          {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
          <button className="btn-primary w-full">Guardar perfil</button>
        </form>

        <SharingSection />

        <section className="card" aria-label="Categorías">
          <div className="flex items-center justify-between p-4">
            <h2 className="font-bold">Categorías{ledger ? ` de ${ledger.name.split(" ")[0]}` : ""}</h2>
            <button className="text-sm font-semibold text-brand-700" onClick={() => setEditing('new')}>＋ Nueva</button>
          </div>
          <ul className="divide-y divide-black/5">
            {categories.map((c) => (
              <li key={c.id}>
                <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-black/[0.02]" onClick={() => setEditing(c)}>
                  <span className="grid size-9 place-items-center rounded-lg text-lg" style={{ backgroundColor: `${c.color}22` }} aria-hidden>{c.icon}</span>
                  <span className="flex-1 font-medium">{c.name}</span>
                  <span className="rounded-full bg-black/5 px-2 py-0.5 text-xs text-ink-2">{c.type}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card space-y-2 p-4" aria-label="Importar datos">
          <h2 className="font-bold">Importar datos</h2>
          <p className="text-sm text-ink-2">Carga movimientos desde un extracto bancario (PDF) o tu hoja de Google Sheets / Excel.</p>
          <Link to="/importar" className="btn-primary w-full">📥 Importar extracto u hoja</Link>
        </section>

        <ResetSection />

        <button className="btn-ghost w-full text-bad" onClick={logout}>Cerrar sesión</button>
        <p className="pb-4 text-center text-xs text-ink-2">FinanzApp · tus datos son privados y solo tú puedes verlos.</p>
      </div>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nueva categoría' : 'Editar categoría'}>
        {editing && (
          <CategoryForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
            onSave={async (data) => {
              if (editing === 'new') await api.createCategory(data)
              else await api.updateCategory(editing.id, data)
              await reloadCategories(); refresh(); setEditing(null); toast('Categoría guardada')
            }}
            onDelete={editing === 'new' ? undefined : async () => {
              await api.deleteCategory(editing.id)
              await reloadCategories(); refresh(); setEditing(null); toast('Categoría eliminada')
            }} />
        )}
      </Sheet>
    </>
  )
}

function CategoryForm({ initial, onSave, onDelete }: { initial?: Category; onSave: (c: Omit<Category, 'id'>) => Promise<void>; onDelete?: () => Promise<void> }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [icon, setIcon] = useState(initial?.icon ?? '📦')
  const [color, setColor] = useState(initial?.color ?? CATEGORY_COLORS[0])
  const [type, setType] = useState<CategoryType>(initial?.type ?? 'variable')
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<void>) => { try { setError(''); await fn() } catch (e) { setError((e as Error).message) } }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return setError('Escribe un nombre'); run(() => onSave({ name: name.trim(), icon, color, type })) }}>
      <div><label className="label" htmlFor="c-name">Nombre</label><input id="c-name" className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <fieldset><legend className="label">Icono</legend>
        <div className="grid grid-cols-10 gap-1">{ICONS.map((i) => (
          <button type="button" key={i} aria-pressed={icon === i} onClick={() => setIcon(i)} className={`rounded-lg p-1 text-xl ${icon === i ? 'bg-brand-100 ring-2 ring-brand-500' : ''}`}>{i}</button>
        ))}</div>
      </fieldset>
      <fieldset><legend className="label">Color</legend>
        <div className="flex flex-wrap gap-2">{CATEGORY_COLORS.map((c) => (
          <button type="button" key={c} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => setColor(c)}
            className={`size-8 rounded-full ${color === c ? 'ring-2 ring-ink ring-offset-2' : ''}`} style={{ backgroundColor: c }} />
        ))}</div>
      </fieldset>
      <fieldset><legend className="label">Tipo</legend>
        <div className="grid grid-cols-2 gap-2">{(['fijo', 'variable'] as const).map((t) => (
          <button type="button" key={t} aria-pressed={type === t} onClick={() => setType(t)}
            className={`rounded-xl border p-3 text-sm font-semibold ${type === t ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-black/10'}`}>
            {t === 'fijo' ? '📌 Fijo (arriendo, servicios…)' : '🔀 Variable (comida, ocio…)'}
          </button>
        ))}</div>
      </fieldset>
      {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
      <div className="flex gap-2">
        {onDelete && <button type="button" className="btn-ghost text-bad" onClick={() => run(onDelete)}>Eliminar</button>}
        <button className="btn-primary flex-1">Guardar</button>
      </div>
    </form>
  )
}

function ResetSection() {
  const { ledger, reloadCategories, refresh } = useApp()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [cats, setCats] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (ledger) return null
  return (
    <section className="card space-y-3 p-4" aria-label="Empezar de cero">
      <h2 className="font-bold">Empezar de cero</h2>
      <p className="text-sm text-ink-2">Borra todos tus gastos, ingresos y presupuestos. No se puede deshacer.</p>
      {!open ? (
        <button className="btn-ghost w-full text-bad" onClick={() => setOpen(true)}>Borrar todos mis datos…</button>
      ) : (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault()
          if (text !== 'BORRAR') return setError('Escribe BORRAR para confirmar')
          setBusy(true)
          try {
            await api.reset(cats)
            await reloadCategories(); refresh()
            setOpen(false); setText(''); setError(''); toast('Listo, empezaste de cero')
          } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
        }}>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={cats} onChange={(e) => setCats(e.target.checked)} />
            También restablecer las categorías a las de fábrica
          </label>
          <div><label className="label" htmlFor="reset-confirm">Escribe BORRAR para confirmar</label>
            <input id="reset-confirm" className="input" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} /></div>
          {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost flex-1" onClick={() => { setOpen(false); setText(''); setError('') }}>Cancelar</button>
            <button className="btn-primary flex-1 bg-bad" disabled={busy || text !== 'BORRAR'}>Borrar todo</button>
          </div>
        </form>
      )}
    </section>
  )
}
