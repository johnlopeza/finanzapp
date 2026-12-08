import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Category } from '../../shared/types'
import { CATEGORY_COLORS } from '../../shared/finance'
import { categorize, normalize } from '../../shared/categorize'
import { parseDaviviendaStatement, type StatementMovement } from '../../shared/statement'
import { analyzeSheet, buildSheetPayload, extractItems, type SheetAnalysis, type SheetItem, type SheetMode } from '../../shared/sheet'
import { detectMovementsSheet, parseMovementsSheet, type SheetMovement } from '../../shared/movements'
import { useApp } from '../context/AppContext'
import { api, ApiError, type ImportPayload } from '../lib/api'
import { formatDate, formatMoney, monthLabel, periodLabel, todayISO } from '../lib/format'
import { inRange, periodContaining } from '../../shared/finance'
import { readPdfItems, readWorkbook, type WorkbookSheet } from '../lib/readers'
import { Header } from '../components/Header'
import { useToast } from '../components/Toast'

type Tab = 'statement' | 'sheet'

export function ImportPage() {
  const [tab, setTab] = useState<Tab>('statement')
  return (
    <>
      <Header title="Importar" showMonth={false} />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        <div className="grid grid-cols-2 rounded-xl bg-black/5 p-1 text-sm font-semibold" role="tablist">
          {([['statement', '🏦 Extracto bancario'], ['sheet', '📊 Hoja de cálculo']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`rounded-lg py-2 ${tab === k ? 'bg-white shadow-sm' : 'text-ink-2'}`}>{label}</button>
          ))}
        </div>
        {tab === 'statement' ? <StatementImport /> : <SheetImport />}
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ helpers */

function findCategory(categories: Category[], name: string): Category | undefined {
  const n = normalize(name)
  return categories.find((c) => normalize(c.name) === n)
}

const SYNONYMS: Record<string, string> = {
  alimentacion: 'Alimentación', comida: 'Alimentación', mercado: 'Alimentación', recreacion: 'Entretenimiento',
  'tarjeta de credito': 'Deudas', creditos: 'Deudas', credito: 'Deudas', casa: 'Vivienda', hogar: 'Vivienda', otros: 'Otros',
}

/** Valor del <select> de categoría: id existente o "new:Nombre" para crearla al importar. */
type CatValue = string

function defaultSheetCategory(categories: Category[], group: string, description: string): CatValue {
  const g = findCategory(categories, group) ?? findCategory(categories, SYNONYMS[normalize(group)] ?? '')
  if (g) return g.id
  // Si la hoja trae su propia categoría (p. ej. "Gastos Fijos"), se respeta y se crea; si no, se adivina por el comercio
  if (group.trim() && normalize(group) !== 'otros') return `new:${group.trim().replace(/\s+/g, ' ')}`
  const guess = categorize(description).category
  if (guess !== 'Otros') {
    const c = findCategory(categories, guess)
    if (c) return c.id
  }
  return (findCategory(categories, 'Otros') ?? categories[0])?.id ?? 'new:Otros'
}

function CategorySelect({ value, onChange, categories, extraNew, label }: {
  value: CatValue; onChange: (v: CatValue) => void; categories: Category[]; extraNew?: string[]; label: string
}) {
  const news = [...new Set([...(extraNew ?? []), ...(value.startsWith('new:') ? [value.slice(4)] : [])])]
    .filter((n) => !findCategory(categories, n))
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
      className="max-w-40 rounded-lg border border-black/10 bg-white px-2 py-1 text-xs" style={{ fontSize: 13 }}>
      {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
      {news.map((n) => <option key={n} value={`new:${n}`}>＋ Nueva: {n}</option>)}
    </select>
  )
}

/** Crea las categorías "new:…" necesarias y devuelve un traductor valor → id. */
async function ensureCategories(values: CatValue[], categories: Category[], reload: () => Promise<void>) {
  const map = new Map<string, string>()
  const pending = [...new Set(values.filter((v) => v.startsWith('new:')).map((v) => v.slice(4)))]
  let i = categories.length
  for (const name of pending) {
    const existing = findCategory(categories, name)
    if (existing) { map.set(`new:${name}`, existing.id); continue }
    try {
      const c = await api.createCategory({ name: name.slice(0, 40), icon: '🏷️', color: CATEGORY_COLORS[i++ % CATEGORY_COLORS.length], type: 'variable' })
      map.set(`new:${name}`, c.id)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) throw err
      const fresh = await api.categories()
      const c = findCategory(fresh, name)
      if (c) map.set(`new:${name}`, c.id)
    }
  }
  if (pending.length) await reload()
  return (v: CatValue) => map.get(v) ?? v
}

function ResultSummary({ children }: { children: ReactNode }) {
  return <div className="safe-bottom sticky bottom-20 z-20 rounded-2xl bg-ink p-3 text-white shadow-lg md:bottom-4">{children}</div>
}

/* --------------------------------------------------------------- extracto */

interface Row extends StatementMovement { selected: boolean; categoryId: CatValue; needsReview?: string | null; categorySource?: SheetMovement['categorySource'] }

/** Presupuesto opcional que acompaña a los movimientos (p. ej. la pestaña "Hoja 1" del mismo libro). */
interface BudgetSource { sheetName: string; items: SheetItem[] }


/** Desde / hasta del periodo. El presupuesto se guarda en el mes en que termina el periodo. */
function RangeInputs({ value, onChange, idPrefix }: { value: { from: string; to: string }; onChange: (v: { from: string; to: string }) => void; idPrefix: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs text-ink-2" htmlFor={`${idPrefix}-from`}>Desde
        <input id={`${idPrefix}-from`} type="date" className="input mt-1 py-1" value={value.from}
          onChange={(e) => e.target.value && onChange({ from: e.target.value, to: value.to < e.target.value ? e.target.value : value.to })} />
      </label>
      <label className="text-xs text-ink-2" htmlFor={`${idPrefix}-to`}>Hasta
        <input id={`${idPrefix}-to`} type="date" className="input mt-1 py-1" value={value.to} min={value.from}
          onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </label>
    </div>
  )
}

const rangeMonth = (r: { to: string }) => ({ year: Number(r.to.slice(0, 4)), month: Number(r.to.slice(5, 7)) })

function MovementsReview({ initialRows, heading, budget }: { initialRows: Row[]; heading: ReactNode; budget?: BudgetSource }) {
  const { categories, currency, refresh, setRange, reloadCategories, user } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const [rows, setRows] = useState<Row[]>(initialRows)
  const [filter, setFilter] = useState<'all' | 'expense' | 'income' | 'review'>('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [withBudget, setWithBudget] = useState(!!budget)
  const [range, setRangeState] = useState(() => {
    const last = initialRows.map((r) => r.date).sort().pop() ?? todayISO()
    const p = periodContaining(last, user?.period_start_day ?? 1)
    return { from: p.from, to: p.to }
  })
  const [onlyRange, setOnlyRange] = useState(false)
  const budgetMonth = range.to.slice(0, 7)
  const applyOnly = (on: boolean, r = range) => {
    setOnlyRange(on)
    if (on) setRows((rs) => rs.map((x) => ({ ...x, selected: inRange(x.date, r.from, r.to) && !x.needsReview })))
  }

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const sel = rows.filter((r) => r.selected)
  const selExp = sel.filter((r) => r.kind === 'expense'), selInc = sel.filter((r) => r.kind === 'income')
  const total = (rs: Row[]) => rs.reduce((a, r) => a + r.amount, 0)
  const newNames = [...new Set(rows.filter((r) => r.categoryId.startsWith('new:')).map((r) => r.categoryId.slice(4)))]
  const reviewCount = rows.filter((r) => r.needsReview).length
  const visible = (r: Row) => filter === 'all' || (filter === 'review' ? !!r.needsReview : r.kind === filter)
  const budgetItems = budget && withBudget ? budget.items : []
  const budgetCats = budgetItems.map((it) => defaultSheetCategory(categories, it.group, it.description))

  async function doImport() {
    if (!sel.length && !budgetItems.length) return
    setBusy(true); setError('')
    try {
      const resolve = await ensureCategories([...selExp.map((r) => r.categoryId), ...budgetCats], categories, reloadCategories)
      const payload: ImportPayload = {
        expenses: selExp.map((r) => ({ category_id: resolve(r.categoryId), amount: r.amount, date: r.date, description: r.description.slice(0, 140), payment_method: r.payment_method, import_ref: r.import_ref })),
        incomes: selInc.map((r) => ({ amount: r.amount, date: r.date, description: r.description.slice(0, 140), import_ref: r.import_ref })),
      }
      if (budgetItems.length && budgetMonth) {
        const cats = new Map(budgetItems.map((it, i) => [it, resolve(budgetCats[i])]))
        payload.budgets = buildSheetPayload(budgetItems, 'budgets', budgetMonth, (it) => cats.get(it)!).budgets
      }
      const res = await api.importData(payload)
      const skipped = res.expenses.skipped + res.incomes.skipped
      toast(`Importados ${res.expenses.inserted} gastos y ${res.incomes.inserted} ingresos${skipped ? ` (${skipped} ya existían)` : ''}` +
        (payload.budgets ? ` · presupuesto de ${monthLabel(Number(budgetMonth.slice(0, 4)), Number(budgetMonth.slice(5)))} (${res.budgets.saved} categorías)` : ''))
      refresh()
      setRange(range.from, range.to)
      nav('/movimientos')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="card p-4 text-sm">
        {heading}
        <div className="mt-3 flex flex-wrap gap-2">
          {([['all', 'Todos'], ['expense', 'Gastos'], ['income', 'Ingresos'], ...(reviewCount ? [['review', `Por revisar (${reviewCount})`]] : [])] as [typeof filter, string][]).map(([k, l]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`chip ${filter === k ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-black/10 bg-white text-ink-2'}`}>{l}</button>
          ))}
          <button className="chip border-black/10 bg-white text-ink-2" onClick={() => setRows(rows.map((r) => ({ ...r, selected: visible(r) ? true : r.selected })))}>Marcar todos</button>
          <button className="chip border-black/10 bg-white text-ink-2" onClick={() => setRows(rows.map((r) => ({ ...r, selected: visible(r) ? false : r.selected })))}>Desmarcar</button>
        </div>
        <div className="mt-3 space-y-2 rounded-xl bg-black/[0.03] p-3">
          <p className="text-xs font-semibold">Periodo (p. ej. del día de pago al día anterior del siguiente)</p>
          <RangeInputs idPrefix="mov-range" value={range} onChange={(r) => { setRangeState(r); if (onlyRange) applyOnly(true, r) }} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-brand-600" checked={onlyRange} onChange={(e) => applyOnly(e.target.checked)} />
            Marcar solo los movimientos de este periodo ({rows.filter((r) => inRange(r.date, range.from, range.to)).length})
          </label>
        </div>
        {budget && (
          <div className="mt-3 space-y-2 rounded-xl bg-black/[0.03] p-3">
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" className="size-5 accent-brand-600" checked={withBudget} onChange={(e) => setWithBudget(e.target.checked)} />
              Guardar también el presupuesto de «{budget.sheetName}» ({budget.items.length} rubros · {formatMoney(total(budget.items as unknown as Row[]), currency)})
            </label>
            {withBudget && (
              <p className="text-xs text-ink-2">Se guarda como presupuesto del periodo de arriba ({monthLabel(rangeMonth(range).year, rangeMonth(range).month)}).</p>
            )}
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}
      </section>

      <ul className="card divide-y divide-black/5" aria-label="Movimientos a importar" data-testid="statement-rows">
        {rows.map((r, i) => !visible(r) ? null : (
          <li key={r.import_ref} className={`flex items-start gap-3 px-3 py-2.5 ${r.selected ? '' : 'opacity-50'}`}>
            <input type="checkbox" className="mt-1 size-5 accent-brand-600" checked={r.selected} onChange={(e) => update(i, { selected: e.target.checked })}
              aria-label={`Importar ${r.description}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{r.description}</p>
              <p className="text-xs text-ink-2">
                {formatDate(r.date)}{r.ownTransfer && ' · entre tus cuentas'}
                {r.categorySource === 'learned' && ' · categoría aprendida de tu hoja'}
                {r.categorySource === 'auto' && r.kind === 'expense' && ' · categoría sugerida'}
              </p>
              {r.needsReview && <p className="text-xs font-medium text-warn">⚠ {r.needsReview}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {r.kind === 'expense' && (
                  <CategorySelect label={`Categoría de ${r.description}`} value={r.categoryId} categories={categories} extraNew={newNames} onChange={(v) => update(i, { categoryId: v })} />
                )}
                <button className="text-xs font-semibold text-brand-700" onClick={() => update(i, { kind: r.kind === 'expense' ? 'income' : 'expense', needsReview: null, selected: true })}>
                  {r.kind === 'expense' ? 'Es un ingreso' : 'Es un gasto'}
                </button>
              </div>
            </div>
            <span className={`shrink-0 text-sm font-semibold tabular-nums ${r.kind === 'income' ? 'text-good' : ''}`}>
              {r.kind === 'income' ? '+' : '-'}{formatMoney(r.amount, currency)}
            </span>
          </li>
        ))}
      </ul>

      <ResultSummary>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs leading-tight">
            <b>{selExp.length}</b> gastos · {formatMoney(total(selExp), currency)}<br />
            <b>{selInc.length}</b> ingresos · {formatMoney(total(selInc), currency)}
          </p>
          <button className="btn bg-brand-500 text-white" disabled={busy || (!sel.length && !budgetItems.length)} onClick={doImport}>
            {busy ? 'Importando…' : `Importar ${sel.length}`}
          </button>
        </div>
      </ResultSummary>
    </>
  )
}

function StatementImport() {
  const { categories } = useApp()
  const [parsed, setParsed] = useState<{ rows: Row[]; bank: string; year: number; month: number; key: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onFile(file: File | undefined) {
    if (!file) return
    setError(''); setParsed(null); setBusy(true)
    try {
      const p = parseDaviviendaStatement(await readPdfItems(file))
      const otros = findCategory(categories, 'Otros') ?? categories[0]
      setParsed({
        bank: p.bank, year: p.year, month: p.month, key: Date.now(),
        rows: p.movements.map((m) => ({ ...m, selected: !m.ownTransfer, categoryId: (findCategory(categories, m.category) ?? otros).id })),
      })
    } catch (err) {
      setError((err as Error).message || 'No pude leer el PDF')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3 p-4">
        <p className="text-sm text-ink-2">
          Sube el <b>PDF del extracto</b> de tu cuenta (por ahora: cuenta de ahorros Davivienda). Se lee en tu dispositivo, te mostramos
          cada movimiento con una categoría sugerida y tú eliges qué importar. Si lo importas dos veces, no se duplica.
          ¿Tienes el extracto en Google Sheets o Excel? Usa la pestaña <b>Hoja de cálculo</b>.
        </p>
        <label className="btn-primary w-full cursor-pointer">
          {busy ? 'Leyendo…' : 'Elegir PDF del extracto'}
          <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} data-testid="pdf-input" />
        </label>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}
      </section>

      {parsed && (
        <MovementsReview key={parsed.key} initialRows={parsed.rows} heading={<>
          <p className="font-bold">{parsed.bank} · {monthLabel(parsed.year, parsed.month)}</p>
          <p className="text-ink-2">{parsed.rows.length} movimientos encontrados. Las transferencias a tus propias cuentas vienen desmarcadas para no contarlas doble.</p>
        </>} />
      )}
    </div>
  )
}

/* ---------------------------------------------------------- hoja de cálculo */

type Mode = SheetMode
interface SheetRow extends SheetItem { selected: boolean; cat: CatValue }

function SheetImport() {
  const { categories, currency, period, refresh, setRange, reloadCategories } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const [url, setUrl] = useState('')
  const [book, setBook] = useState<WorkbookSheet[] | null>(null)
  const [sheetIdx, setSheetIdx] = useState(0)
  const [column, setColumn] = useState<number | null>(null)
  const [mode, setMode] = useState<Mode>('both')
  const [range, setRangeState] = useState({ from: period.from, to: period.to })
  const target = range.to.slice(0, 7)
  const [rows, setRows] = useState<SheetRow[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [movs, setMovs] = useState<{ rows: Row[]; key: number } | null>(null)

  const analysis: SheetAnalysis | null = useMemo(() => (book ? analyzeSheet(book[sheetIdx].rows) : null), [book, sheetIdx])
  const layouts = useMemo(() => book?.map((s) => detectMovementsSheet(s.rows)) ?? [], [book])
  // Hoja de presupuesto que acompaña a una hoja de movimientos (otra pestaña con Categoría · Descripción · montos)
  const budgetSource = useMemo((): BudgetSource | undefined => {
    if (!book) return undefined
    const cands = book.map((s, i) => ({ s, i, a: layouts[i] ? null : analyzeSheet(s.rows) })).filter((c) => c.a && c.a.defaultColumn !== null)
    const pick = cands.find((c) => /presupuesto|plan|hoja ?1/i.test(c.s.name)) ?? cands[0]
    if (!pick) return undefined
    const items = extractItems(pick.s.rows, pick.a!, pick.a!.defaultColumn!)
    return items.length ? { sheetName: pick.s.name, items } : undefined
  }, [book, layouts])

  function load(sheets: WorkbookSheet[]) {
    const usable = sheets.map((s, i) => ({ i, m: detectMovementsSheet(s.rows), a: analyzeSheet(s.rows), name: s.name }))
    const pick = usable.find((u) => u.m) ?? usable.find((u) => u.a && /gasto/i.test(u.name)) ?? usable.find((u) => u.a)
    if (!pick) throw new Error('No encontré una tabla con montos en el archivo')
    setBook(sheets)
    selectSheet(sheets, pick.i)
  }

  function selectSheet(sheets: WorkbookSheet[], i: number) {
    setSheetIdx(i)
    const layout = detectMovementsSheet(sheets[i].rows)
    if (layout) {
      const otros = findCategory(categories, 'Otros') ?? categories[0]
      const parsed = parseMovementsSheet(sheets[i].rows, layout)
      if (!parsed.length) throw new Error('La hoja de movimientos no tiene filas con fecha y valor')
      setMovs({
        key: Date.now(),
        rows: parsed.map((m) => {
          const cat = defaultSheetCategory(categories, m.category, m.description)
          return { ...m, selected: !m.needsReview, categoryId: m.categorySource === 'auto' && cat.startsWith('new:') ? otros.id : cat }
        }),
      })
      setRows([])
      return
    }
    setMovs(null)
    const a = analyzeSheet(sheets[i].rows)
    const col = a?.defaultColumn ?? null
    setColumn(col)
    setMode(/ingreso/i.test(sheets[i].name) ? 'incomes' : sheets.some((s) => detectMovementsSheet(s.rows)) ? 'budgets' : 'both')
    buildRows(sheets[i], a, col)
  }

  function buildRows(sheet: WorkbookSheet, a: SheetAnalysis | null, col: number | null) {
    if (!a || col === null) return setRows([])
    setRows(extractItems(sheet.rows, a, col).map((it) => ({ ...it, selected: true, cat: defaultSheetCategory(categories, it.group, it.description) })))
  }

  async function fromUrl() {
    setError(''); setBusy(true)
    try {
      const blob = await api.downloadSheet(url)
      load(await readWorkbook(blob, 'sheet.xlsx'))
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  async function fromFile(file: File | undefined) {
    if (!file) return
    setError(''); setBusy(true)
    try { load(await readWorkbook(file, file.name)) } catch (err) { setError((err as Error).message || 'No pude leer el archivo') } finally { setBusy(false) }
  }

  const groups = useMemo(() => {
    const m = new Map<string, number[]>()
    rows.forEach((r, i) => m.set(r.group, [...(m.get(r.group) ?? []), i]))
    return [...m.entries()]
  }, [rows])
  const newNames = [...new Set(rows.map((r) => r.group))]
  const selected = rows.filter((r) => r.selected)
  const total = selected.reduce((a, r) => a + r.amount, 0)
  const [ty, tm] = target.split('-').map(Number)

  async function doImport() {
    if (!selected.length) return
    setBusy(true); setError('')
    try {
      const resolve = mode === 'incomes' ? (v: string) => v : await ensureCategories(selected.map((r) => r.cat), categories, reloadCategories)
      const payload: ImportPayload = buildSheetPayload(selected, mode, target, (r) => resolve((r as SheetRow).cat), range.from)
      const res = await api.importData(payload)
      const dup = res.expenses.skipped ? ` (${res.expenses.skipped} ya existían)` : ''
      toast(mode === 'both' ? `Importados ${res.expenses.inserted} gastos${dup} y presupuesto de ${monthLabel(ty, tm)} (${res.budgets.saved} categorías)`
        : mode === 'budgets' ? `Presupuesto de ${monthLabel(ty, tm)} guardado (${res.budgets.saved} categorías)`
        : mode === 'expenses' ? `Importados ${res.expenses.inserted} gastos${res.expenses.skipped ? ` (${res.expenses.skipped} ya existían)` : ''}`
        : `Importados ${res.incomes.inserted} ingresos${res.incomes.skipped ? ` (${res.incomes.skipped} ya existían)` : ''}`)
      refresh()
      setRange(range.from, range.to)
      nav(mode === 'budgets' ? '/presupuestos' : '/')
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3 p-4">
        <p className="text-sm text-ink-2">
          Sirven dos formatos: <b>movimientos</b> (<i>Fecha · Movimiento · Valor · Categoría · Descripción</i>, los valores negativos son gastos)
          o <b>planificación</b> (<i>Categoría · Descripción · meses</i>, tomamos la última columna con datos).
          Si tu archivo tiene ambas pestañas, importamos los movimientos y, si quieres, el presupuesto en el mismo paso.
        </p>
        <details className="text-xs text-ink-2">
          <summary className="cursor-pointer font-semibold">¿El enlace no abre?</summary>
          <p className="mt-1">Google solo deja leer la hoja si está compartida: en Google Sheets toca <b>Compartir → Acceso general → "Cualquier persona con el enlace"</b> (Lector).
            Si prefieres no compartirla, usa <b>Archivo → Descargar → Microsoft Excel (.xlsx)</b> y súbela con el botón de abajo: el archivo se lee solo en tu dispositivo.</p>
        </details>
        <div className="flex gap-2">
          <label htmlFor="sheet-url" className="sr-only">Enlace de Google Sheets</label>
          <input id="sheet-url" className="input min-w-0 flex-1" placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn-primary shrink-0" disabled={busy || !url.trim()} onClick={fromUrl}>Abrir</button>
        </div>
        <label className="btn-ghost w-full cursor-pointer">
          {busy ? 'Leyendo…' : 'O sube el archivo (.xlsx, .csv)'}
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only"
            onChange={(e) => fromFile(e.target.files?.[0])} data-testid="sheet-input" />
        </label>
        {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-medium text-bad">{error}</p>}
      </section>

      {book && (
        <section className="card grid gap-3 p-4 sm:grid-cols-2">
          <label className="text-xs text-ink-2">Hoja
            <select className="input mt-1" value={sheetIdx} onChange={(e) => { try { selectSheet(book, Number(e.target.value)) } catch (err) { setError((err as Error).message) } }}>
              {book.map((s, i) => <option key={i} value={i} disabled={!layouts[i] && !analyzeSheet(s.rows)}>{s.name}{layouts[i] ? ' (movimientos)' : ''}</option>)}
            </select>
          </label>
          {!movs && <>
          <label className="text-xs text-ink-2">Columna (mes)
            <select className="input mt-1" value={column ?? ''} onChange={(e) => { const c = Number(e.target.value); setColumn(c); buildRows(book[sheetIdx], analysis, c) }}>
              {analysis?.columns.map((c) => (
                <option key={c.index} value={c.index}>{c.label}{c.index === analysis.defaultColumn ? ' (última)' : ''}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-ink-2">Importar como
            <select className="input mt-1" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="both">Movimientos y presupuesto del mes</option>
              <option value="budgets">Solo presupuesto del mes (límites por categoría)</option>
              <option value="expenses">Solo gastos del mes</option>
              <option value="incomes">Ingresos del mes</option>
            </select>
          </label>
          <div className="text-xs text-ink-2">Periodo
            <div className="mt-1"><RangeInputs idPrefix="plan-range" value={range} onChange={setRangeState} /></div>
          </div>
          </>}
        </section>
      )}

      {movs && (
        <MovementsReview key={movs.key} initialRows={movs.rows} budget={budgetSource} heading={<>
          <p className="font-bold">{book![sheetIdx].name} · {movs.rows.length} movimientos</p>
          <p className="text-ink-2">Los valores negativos son gastos y los positivos ingresos. Usamos la categoría de tu hoja; las filas "Por clasificar" se categorizan con lo que ya clasificaste o por el comercio.</p>
        </>} />
      )}

      {book && !movs && groups.length === 0 && <p className="card p-6 text-center text-sm text-ink-2">Esa columna no tiene montos.</p>}

      {groups.map(([group, idxs]) => (
        <section key={group} className="card" aria-label={group}>
          <div className="flex items-center justify-between gap-2 border-b border-black/5 px-3 py-2">
            <h3 className="truncate text-sm font-bold">{group}</h3>
            {mode !== 'incomes' && (
              <CategorySelect label={`Categoría para todo ${group}`} categories={categories} extraNew={newNames}
                value={rows[idxs[0]].cat} onChange={(v) => setRows((rs) => rs.map((r, j) => (idxs.includes(j) ? { ...r, cat: v } : r)))} />
            )}
          </div>
          <ul className="divide-y divide-black/5">
            {idxs.map((i) => {
              const r = rows[i]
              return (
                <li key={i} className={`flex items-center gap-3 px-3 py-2 ${r.selected ? '' : 'opacity-50'}`}>
                  <input type="checkbox" className="size-5 accent-brand-600" checked={r.selected} aria-label={`Importar ${r.description}`}
                    onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, selected: e.target.checked } : x)))} />
                  <span className="min-w-0 flex-1 truncate text-sm">{r.description}</span>
                  {mode !== 'incomes' && (
                    <CategorySelect label={`Categoría de ${r.description}`} categories={categories} extraNew={newNames} value={r.cat}
                      onChange={(v) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, cat: v } : x)))} />
                  )}
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(r.amount, currency)}</span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {!movs && selected.length > 0 && (
        <ResultSummary>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs leading-tight"><b>{selected.length}</b> filas · {formatMoney(total, currency)}<br />→ {periodLabel({ year: ty, month: tm, ...range })}</p>
            <button className="btn bg-brand-500 text-white" disabled={busy} onClick={doImport}>{busy ? 'Importando…' : 'Importar'}</button>
          </div>
        </ResultSummary>
      )}
    </div>
  )
}
