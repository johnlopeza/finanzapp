import type { Category, Expense } from '../../shared/types'
import { PAYMENT_METHODS } from '../../shared/types'
import { formatDate, formatMoney } from '../lib/format'

export function ExpenseRow({ expense, category, currency, onClick, currentUserId }: { expense: Expense; category?: Category; currency: string; onClick?: () => void; currentUserId?: string }) {
  const pm = PAYMENT_METHODS.find((p) => p.value === expense.payment_method)
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-black/[0.03]" data-testid="expense-row">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ backgroundColor: `${category?.color ?? '#888888'}22` }} aria-hidden>
        {category?.icon ?? '💸'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{expense.description || category?.name || 'Gasto'}</span>
        <span className="block truncate text-xs text-ink-2">{category?.name} · {formatDate(expense.date)} · {pm?.label}
          {expense.created_by_name && expense.created_by !== currentUserId && <> · <span className="font-medium text-brand-700">por {expense.created_by_name.split(' ')[0]}</span></>}</span>
      </span>
      <span className="font-semibold tabular-nums">-{formatMoney(expense.amount, currency)}</span>
    </button>
  )
}
