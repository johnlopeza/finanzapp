import { shiftMonth } from '../../shared/finance'
import { useApp } from '../context/AppContext'
import { monthLabel } from '../lib/format'

export function MonthSwitcher() {
  const { period, setPeriod } = useApp()
  const go = (d: number) => setPeriod(shiftMonth(period.year, period.month, d))
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => go(-1)} className="rounded-full p-2 hover:bg-black/5" aria-label="Mes anterior">‹</button>
      <span className="min-w-32 text-center text-sm font-semibold" aria-live="polite">{monthLabel(period.year, period.month)}</span>
      <button onClick={() => go(1)} className="rounded-full p-2 hover:bg-black/5" aria-label="Mes siguiente">›</button>
    </div>
  )
}
