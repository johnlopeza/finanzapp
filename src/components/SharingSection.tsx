import { useState, type FormEvent } from 'react'
import { useApp } from '../context/AppContext'
import { api } from '../lib/api'
import { useToast } from './Toast'

/** Ajustes > Compartir: invitar por correo, quitar acceso y salir de finanzas compartidas. */
export function SharingSection() {
  const { shares, setShares, ledger, switchLedger } = useApp()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function invite(e: FormEvent) {
    e.preventDefault()
    if (!email.trim()) return setError('Escribe el correo de la persona')
    setBusy(true)
    setError('')
    try {
      setShares(await api.share(email.trim()))
      setEmail('')
      toast('Finanzas compartidas ✓')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card space-y-4 p-4" aria-label="Compartir finanzas">
      <div>
        <h2 className="font-bold">👥 Compartir mis finanzas</h2>
        <p className="mt-1 text-sm text-ink-2">
          La persona que invites (por ejemplo tu pareja) podrá ver y editar tus gastos, ingresos, presupuestos y categorías.
          Debe tener su propia cuenta en FinanzApp.
        </p>
      </div>
      <form onSubmit={invite} className="flex gap-2" noValidate>
        <label htmlFor="share-email" className="sr-only">Correo de la persona</label>
        <input id="share-email" type="email" inputMode="email" autoComplete="off" className="input min-w-0 flex-1"
          placeholder="correo@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn-primary shrink-0" disabled={busy}>{busy ? '…' : 'Compartir'}</button>
      </form>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}

      {shares.members.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink-2">Tienen acceso a tus finanzas</h3>
          <ul className="divide-y divide-black/5" data-testid="share-members">
            {shares.members.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-ink-2">{p.email}</span></span>
                <button className="shrink-0 text-sm font-semibold text-bad" onClick={async () => {
                  if (!confirm(`¿Quitar el acceso de ${p.name} a tus finanzas?`)) return
                  setShares(await api.removeMember(p.id)); toast('Acceso quitado')
                }}>Quitar</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {shares.sharedWithMe.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink-2">Compartieron contigo</h3>
          <ul className="divide-y divide-black/5">
            {shares.sharedWithMe.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-ink-2">{p.email}</span></span>
                <span className="flex shrink-0 gap-3 text-sm font-semibold">
                  {ledger?.id !== p.id && <button className="text-brand-700" onClick={() => switchLedger(p.id)}>Abrir</button>}
                  <button className="text-bad" onClick={async () => {
                    if (!confirm(`¿Dejar de ver las finanzas de ${p.name}?`)) return
                    if (ledger?.id === p.id) await switchLedger(null)
                    setShares(await api.leaveShared(p.id)); toast('Saliste de las finanzas compartidas')
                  }}>Salir</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
