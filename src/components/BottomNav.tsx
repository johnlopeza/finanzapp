import { NavLink } from 'react-router-dom'
import { useApp } from '../context/AppContext'

const items = [
  { to: '/', label: 'Inicio', icon: '🏠' },
  { to: '/movimientos', label: 'Movimientos', icon: '🧾' },
  null,
  { to: '/presupuestos', label: 'Presupuesto', icon: '🎯' },
  { to: '/analitica', label: 'Análisis', icon: '📊' },
]

/** Navegación inferior táctil con botón central de acción rápida. En escritorio se muestra como barra lateral. */
export function BottomNav() {
  const { openQuickAdd } = useApp()
  return (
    <nav aria-label="Navegación principal"
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-black/5 bg-white/95 backdrop-blur md:inset-x-auto md:left-0 md:top-0 md:w-56 md:border-r md:border-t-0">
      <div className="hidden px-5 py-6 text-xl font-extrabold text-brand-700 md:block">💰 FinanzApp</div>
      <ul className="mx-auto grid max-w-md grid-cols-5 items-end md:flex md:max-w-none md:flex-col md:items-stretch md:gap-1 md:px-3">
        {items.map((it, i) =>
          it ? (
            <li key={it.to}>
              <NavLink to={it.to} end={it.to === '/'}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium md:min-h-0 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:py-2.5 md:text-sm ${
                    isActive ? 'text-brand-700 md:bg-brand-50' : 'text-ink-2 hover:text-ink'}`}>
                <span className="text-xl md:text-lg" aria-hidden>{it.icon}</span>{it.label}
              </NavLink>
            </li>
          ) : (
            <li key={i} className="flex justify-center md:order-first md:mb-3">
              <button onClick={() => openQuickAdd('expense')} aria-label="Registrar gasto"
                className="-mt-6 grid size-14 place-items-center rounded-full bg-brand-600 text-3xl text-white shadow-lg shadow-brand-600/30 active:scale-95 md:mt-0 md:flex md:size-auto md:w-full md:gap-2 md:rounded-xl md:py-3 md:text-base md:font-semibold">
                <span aria-hidden>+</span><span className="hidden md:inline">Nuevo gasto</span>
              </button>
            </li>
          ),
        )}
      </ul>
    </nav>
  )
}
