import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { MonthSwitcher } from './MonthSwitcher'
import { LedgerSwitcher } from './LedgerSwitcher'

export function Header({ title, showMonth = true, right }: { title: string; showMonth?: boolean; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-black/5 bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2">
        <h1 className="text-lg font-bold">{title}</h1>
        <div className="flex items-center gap-1">
          {showMonth && <MonthSwitcher />}
          {right ?? (
            <Link to="/ajustes" className="rounded-full p-2 text-xl hover:bg-black/5" aria-label="Ajustes">⚙️</Link>
          )}
        </div>
      </div>
      {showMonth && <LedgerSwitcher />}
    </header>
  )
}
