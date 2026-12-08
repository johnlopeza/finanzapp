import { useState } from 'react'
import { addDays, daysBetween, periodContaining, periodRange } from '../../shared/finance'
import { useApp } from '../context/AppContext'
import { periodLabel, todayISO } from '../lib/format'
import { Sheet } from './Sheet'
import { useToast } from './Toast'

/** Selector del periodo: flechas para el anterior/siguiente y, al tocar el nombre, fechas desde/hasta. */
export function MonthSwitcher() {
  const { period, shiftPeriod } = useApp()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => shiftPeriod(-1)} className="rounded-full p-2 hover:bg-black/5" aria-label="Periodo anterior">‹</button>
      <button onClick={() => setOpen(true)} className="min-w-32 rounded-lg px-1 py-1 text-center text-sm font-semibold hover:bg-black/5"
        aria-label={`Periodo: ${periodLabel(period)}. Cambiar fechas`} aria-live="polite">
        {periodLabel(period)} <span aria-hidden className="text-xs text-ink-2">▾</span>
      </button>
      <button onClick={() => shiftPeriod(1)} className="rounded-full p-2 hover:bg-black/5" aria-label="Periodo siguiente">›</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Periodo">
        {open && <PeriodForm onDone={() => setOpen(false)} />}
      </Sheet>
    </div>
  )
}

function PeriodForm({ onDone }: { onDone: () => void }) {
  const { period, setRange, user, saveCycle, ledger } = useApp()
  const toast = useToast()
  const [from, setFrom] = useState(period.from)
  const [to, setTo] = useState(period.to)
  const startDay = Number(from.slice(8, 10))
  // ¿El rango es un ciclo mensual (del día X al X-1 del mes siguiente)?
  const isCycle = startDay <= 28 && periodRange(Number(to.slice(0, 4)), Number(to.slice(5, 7)), startDay).from === from &&
    periodRange(Number(to.slice(0, 4)), Number(to.slice(5, 7)), startDay).to === to
  const [repeat, setRepeat] = useState(isCycle && user?.period_start_day === startDay)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const presets = [1, 15, 25].map((d) => ({ d, ...periodContaining(todayISO(), d) }))

  async function apply(e: React.FormEvent) {
    e.preventDefault()
    if (!from || !to || from > to) return setError('La fecha "hasta" debe ser igual o posterior a "desde"')
    if (daysBetween(from, to) > 92) return setError('El periodo puede durar máximo 3 meses')
    setBusy(true)
    try {
      if (repeat && isCycle && !ledger && user && user.period_start_day !== startDay) {
        await saveCycle(startDay, { year: Number(to.slice(0, 4)), month: Number(to.slice(5, 7)) })
        toast(startDay === 1 ? 'Tus periodos ahora son meses calendario' : `Tus periodos ahora van del ${startDay} al ${startDay - 1}`)
      } else {
        setRange(from, to)
      }
      onDone()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <form className="space-y-4" onSubmit={apply}>
      <p className="text-sm text-ink-2">
        Elige desde y hasta qué fecha ver tus gastos. Si te pagan el 25, usa un periodo del 25 al 24: el presupuesto que aplica es el del mes en que termina.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="p-from">Desde</label>
          <input id="p-from" type="date" className="input" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="p-to">Hasta</label>
          <input id="p-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button type="button" key={p.d} className="chip border-black/10 bg-white text-ink-2"
            onClick={() => { setFrom(p.from); setTo(p.to); setRepeat(true) }}>
            {p.d === 1 ? 'Mes calendario' : `Del ${p.d} al ${p.d - 1}`}
          </button>
        ))}
        <button type="button" className="chip border-black/10 bg-white text-ink-2" onClick={() => { setFrom(addDays(todayISO(), -29)); setTo(todayISO()); setRepeat(false) }}>
          Últimos 30 días
        </button>
      </div>
      {isCycle && !ledger && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-brand-600" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          <span>Usar siempre este ciclo: {startDay === 1 ? 'mes calendario' : `del ${startDay} de un mes al ${startDay - 1} del siguiente`} (se guarda en tu perfil)</span>
        </label>
      )}
      {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>Ver periodo</button>
    </form>
  )
}
