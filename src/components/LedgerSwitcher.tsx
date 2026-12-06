import { useApp } from '../context/AppContext'

/**
 * Selector de finanzas activas: las propias o las que otra persona compartió conmigo.
 * Solo aparece si alguien compartió sus finanzas con el usuario.
 */
export function LedgerSwitcher() {
  const { user, ledger, shares, switchLedger } = useApp()
  if (!shares.sharedWithMe.length) return null
  return (
    <div className={`border-b px-4 py-2 ${ledger ? 'border-brand-100 bg-brand-50' : 'border-black/5 bg-white'}`}>
      <div className="mx-auto flex max-w-3xl items-center gap-2 text-sm">
        <span aria-hidden>👥</span>
        <label htmlFor="ledger" className="shrink-0 text-ink-2">Finanzas de</label>
        <select id="ledger" value={ledger?.id ?? ''} onChange={(e) => switchLedger(e.target.value || null)}
          className="min-w-0 flex-1 truncate rounded-lg border border-black/10 bg-white px-2 py-1.5 font-semibold sm:flex-none"
          style={{ fontSize: 14 }}>
          <option value="">{user!.name.split(' ')[0]} (mías)</option>
          {shares.sharedWithMe.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {ledger && <span className="hidden text-xs text-brand-700 sm:inline">Puedes ver y editar</span>}
      </div>
    </div>
  )
}
