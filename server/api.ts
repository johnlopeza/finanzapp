// Router HTTP de la API REST (/api/*). Es independiente de Netlify para poder probarlo con Request/Response estándar.
import type { Repo } from './repo'
import { hashPassword, signToken, verifyPassword, verifyToken } from './auth'
import { buildMonthSummary, daysBetween, monthRange } from '../shared/finance'
import type { CategoryType, PaymentMethod } from '../shared/types'

export interface ApiDeps {
  repo: Repo
  jwtSecret: string
  now?: () => Date
  /** Para pruebas: reemplaza la descarga de Google */
  fetchSheet?: (url: string) => Promise<Response>
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COLOR_RE = /^#[0-9a-f]{6}$/i
const PAYMENT: PaymentMethod[] = ['efectivo', 'debito', 'credito', 'transferencia', 'otro']
const CAT_TYPES: CategoryType[] = ['fijo', 'variable']
const CURRENCIES = ['COP', 'USD', 'EUR', 'MXN', 'ARS', 'CLP', 'PEN']

function str(v: unknown, field: string, { max = 200, min = 0, optional = false } = {}): string | undefined {
  if (v === undefined || v === null) {
    if (optional) return undefined
    throw new HttpError(400, `El campo "${field}" es obligatorio`)
  }
  if (typeof v !== 'string') throw new HttpError(400, `El campo "${field}" debe ser texto`)
  const s = v.trim()
  if (s.length < min) throw new HttpError(400, `El campo "${field}" es obligatorio`)
  if (s.length > max) throw new HttpError(400, `El campo "${field}" es demasiado largo`)
  return s
}
function money(v: unknown, field: string, { optional = false, allowZero = false } = {}): number | undefined {
  if (v === undefined || v === null || v === '') {
    if (optional) return undefined
    throw new HttpError(400, `El campo "${field}" es obligatorio`)
  }
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new HttpError(400, `"${field}" debe ser un número`)
  if (allowZero ? n < 0 : n <= 0) throw new HttpError(400, `"${field}" debe ser mayor que ${allowZero ? 'o igual a ' : ''}0`)
  if (n > 1e12) throw new HttpError(400, `"${field}" es demasiado grande`)
  return Math.round(n * 100) / 100
}
function date(v: unknown, field: string, optional = false): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (optional) return undefined
    throw new HttpError(400, `El campo "${field}" es obligatorio`)
  }
  if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, `"${field}" debe tener formato AAAA-MM-DD`)
  return v
}
function oneOf<T extends string>(v: unknown, list: T[], field: string, optional = false): T | undefined {
  if (v === undefined || v === null) {
    if (optional) return undefined
    throw new HttpError(400, `El campo "${field}" es obligatorio`)
  }
  if (!list.includes(v as T)) throw new HttpError(400, `"${field}" no es válido`)
  return v as T
}
function uuid(v: unknown, field: string): string {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(400, `"${field}" no es válido`)
  return v
}
function int(v: string | null, field: string, min: number, max: number): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `"${field}" no es válido`)
  return n
}

const MAX_IMPORT = 3000
const MAX_SHEET_BYTES = 10 * 1024 * 1024

/** Extrae el id de archivo de un enlace de Google Sheets / Drive. */
export function googleFileId(url: string): string | null {
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !['docs.google.com', 'drive.google.com'].includes(u.hostname)) return null
  const m = u.pathname.match(/\/d\/([A-Za-z0-9_-]{10,})/) ?? (u.searchParams.get('id')?.match(/^([A-Za-z0-9_-]{10,})$/) ?? null)
  return m ? m[1] : null
}

/** Resultado de intentar descargar un archivo de Google por enlace. */
export type SheetFetch = (url: string) => Promise<Response>

const PRIVATE_MSG =
  'Tu hoja es privada: Google no deja descargarla con el enlace. En Google Sheets toca Compartir → Acceso general → ' +
  '"Cualquier persona con el enlace" (Lector) y vuelve a intentar, o descárgala como .xlsx (Archivo → Descargar) y súbela aquí.'

export async function downloadGoogleSheet(id: string, doFetch: SheetFetch = (u) => fetch(u, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (FinanzApp importador)' } })): Promise<ArrayBuffer> {
  // Hoja nativa de Google → exportar a xlsx; archivo .xlsx subido a Drive → descarga directa.
  const candidates = [
    `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`,
    `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${id}`,
  ]
  let privateFile = false
  let notFound = false
  for (const url of candidates) {
    let res: Response
    try {
      res = await doFetch(url)
    } catch {
      continue
    }
    const finalUrl = new URL(res.url || url)
    const h = finalUrl.hostname
    if (!(h === 'google.com' || h.endsWith('.google.com') || h.endsWith('.googleusercontent.com'))) continue
    // Sin permiso Google redirige al inicio de sesión (o responde 401/403)
    if (finalUrl.hostname === 'accounts.google.com' || /ServiceLogin|signin/i.test(finalUrl.pathname) || res.status === 401 || res.status === 403) {
      privateFile = true
      continue
    }
    if (res.status === 404) { notFound = true; continue }
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || type.includes('text/html')) continue
    const buf = await res.arrayBuffer()
    if (buf.byteLength > MAX_SHEET_BYTES) throw new HttpError(413, 'El archivo es demasiado grande (máx. 10 MB)')
    // Un .xlsx es un ZIP: empieza por "PK"
    const head = new Uint8Array(buf.slice(0, 2))
    if (head[0] === 0x50 && head[1] === 0x4b) return buf
  }
  if (privateFile) throw new HttpError(422, PRIVATE_MSG)
  if (notFound) throw new HttpError(404, 'No encontré ese archivo en Google. Revisa que el enlace esté completo.')
  throw new HttpError(422, 'No pude descargar el archivo. Compártelo como "Cualquier persona con el enlace" o descárgalo como .xlsx y súbelo aquí.')
}

function localToday(now: Date) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function createApi(deps: ApiDeps) {
  const { repo, jwtSecret } = deps
  const now = deps.now ?? (() => new Date())

  async function body(req: Request): Promise<Record<string, unknown>> {
    try {
      const b = await req.json()
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error()
      return b as Record<string, unknown>
    } catch {
      throw new HttpError(400, 'Cuerpo JSON inválido')
    }
  }

  /**
   * Autentica la petición. `actorId` es quien hace la petición; `ledgerId` es el dueño de las finanzas
   * sobre las que actúa (el propio usuario, o alguien que las compartió con él vía cabecera X-Ledger).
   */
  async function auth(req: Request): Promise<{ actorId: string; ledgerId: string }> {
    const header = req.headers.get('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    const actorId = token ? verifyToken(token, jwtSecret, now().getTime()) : null
    if (!actorId) throw new HttpError(401, 'Sesión inválida o expirada')
    const user = await repo.getUser(actorId)
    if (!user) throw new HttpError(401, 'Sesión inválida o expirada')
    const requested = req.headers.get('x-ledger')
    if (!requested || requested === actorId) return { actorId, ledgerId: actorId }
    if (!UUID_RE.test(requested) || !(await repo.hasAccess(actorId, requested))) {
      throw new HttpError(403, 'No tienes acceso a esas finanzas')
    }
    return { actorId, ledgerId: requested }
  }

  async function route(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/'
    const seg = path.split('/').filter(Boolean)
    const m = req.method
    const q = url.searchParams

    // ---------- Público ----------
    if (path === '/health' && m === 'GET') return json({ ok: true })

    if (path === '/auth/register' && m === 'POST') {
      const b = await body(req)
      const email = str(b.email, 'email', { max: 254 })!.toLowerCase()
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Correo electrónico inválido')
      const password = typeof b.password === 'string' ? b.password : ''
      if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres')
      if (password.length > 200) throw new HttpError(400, 'La contraseña es demasiado larga')
      const name = str(b.name, 'nombre', { min: 1, max: 80 })!
      const currency = oneOf(b.currency ?? 'COP', CURRENCIES, 'moneda')!
      const user = await repo.createUser({ email, passwordHash: await hashPassword(password), name, currency })
      if (!user) throw new HttpError(409, 'Ya existe una cuenta con ese correo')
      return json({ token: signToken(user.id, jwtSecret, now().getTime()), user }, 201)
    }

    if (path === '/auth/login' && m === 'POST') {
      const b = await body(req)
      const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
      const password = typeof b.password === 'string' ? b.password : ''
      const found = email ? await repo.findUserByEmail(email) : null
      if (!found || !(await verifyPassword(password, found.password_hash))) {
        throw new HttpError(401, 'Correo o contraseña incorrectos')
      }
      const { password_hash: _ignored, ...user } = found
      return json({ token: signToken(user.id, jwtSecret, now().getTime()), user })
    }

    // ---------- Privado ----------
    const { actorId: userId, ledgerId } = await auth(req)

    if (path === '/me') {
      if (m === 'GET') return json(await repo.getUser(userId))
      if (m === 'PATCH') {
        const b = await body(req)
        const user = await repo.updateUser(userId, {
          name: str(b.name, 'nombre', { min: 1, max: 80, optional: true }),
          currency: oneOf(b.currency, CURRENCIES, 'moneda', true),
          monthly_savings_goal: money(b.monthly_savings_goal, 'meta de ahorro', { optional: true, allowZero: true }),
          period_start_day: b.period_start_day === undefined || b.period_start_day === null ? undefined : int(String(b.period_start_day), 'día de inicio del periodo', 1, 28),
        })
        return json(user)
      }
    }

    // ---------- Compartir finanzas ----------
    if (seg[0] === 'shares') {
      if (seg.length === 1 && m === 'GET') return json(await repo.listShares(userId))
      if (seg.length === 1 && m === 'POST') {
        const b = await body(req)
        const email = str(b.email, 'email', { max: 254 })!.toLowerCase()
        if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Correo electrónico inválido')
        const member = await repo.findUserByEmail(email)
        if (!member) throw new HttpError(404, 'No existe una cuenta con ese correo. Pídele que se registre primero en FinanzApp.')
        if (member.id === userId) throw new HttpError(400, 'No puedes compartir contigo mismo')
        if (!(await repo.addShare(userId, member.id))) throw new HttpError(409, 'Ya compartes tus finanzas con esa persona')
        return json((await repo.listShares(userId)), 201)
      }
      // DELETE /shares/members/:id → dejo de compartir mis finanzas con esa persona
      if (seg.length === 3 && seg[1] === 'members' && m === 'DELETE') {
        if (!(await repo.removeShare(userId, uuid(seg[2], 'id')))) throw new HttpError(404, 'No compartes tus finanzas con esa persona')
        return json(await repo.listShares(userId))
      }
      // DELETE /shares/shared/:id → salgo de las finanzas que alguien compartió conmigo
      if (seg.length === 3 && seg[1] === 'shared' && m === 'DELETE') {
        if (!(await repo.removeShare(uuid(seg[2], 'id'), userId))) throw new HttpError(404, 'No tienes acceso a esas finanzas')
        return json(await repo.listShares(userId))
      }
    }

    if (seg[0] === 'categories') {
      if (seg.length === 1 && m === 'GET') return json(await repo.listCategories(ledgerId))
      if (seg.length === 1 && m === 'POST') {
        const b = await body(req)
        const cat = await repo.createCategory(ledgerId, {
          name: str(b.name, 'nombre', { min: 1, max: 40 })!,
          icon: str(b.icon ?? '💸', 'icono', { min: 1, max: 8 })!,
          color: COLOR_RE.test(String(b.color)) ? String(b.color) : '#257de0',
          type: oneOf(b.type ?? 'variable', CAT_TYPES, 'tipo')!,
        })
        if (!cat) throw new HttpError(409, 'Ya tienes una categoría con ese nombre')
        return json(cat, 201)
      }
      if (seg.length === 2) {
        const id = uuid(seg[1], 'id')
        if (m === 'PATCH') {
          const b = await body(req)
          if (b.color !== undefined && !COLOR_RE.test(String(b.color))) throw new HttpError(400, '"color" no es válido')
          const cat = await repo.updateCategory(ledgerId, id, {
            name: str(b.name, 'nombre', { min: 1, max: 40, optional: true }),
            icon: str(b.icon, 'icono', { min: 1, max: 8, optional: true }),
            color: b.color as string | undefined,
            type: oneOf(b.type, CAT_TYPES, 'tipo', true),
          })
          if (!cat) throw new HttpError(404, 'Categoría no encontrada')
          return json(cat)
        }
        if (m === 'DELETE') {
          if (await repo.categoryInUse(ledgerId, id)) throw new HttpError(409, 'No puedes borrar una categoría con gastos registrados')
          if (!(await repo.deleteCategory(ledgerId, id))) throw new HttpError(404, 'Categoría no encontrada')
          return json({ ok: true })
        }
      }
    }

    if (seg[0] === 'expenses') {
      if (seg.length === 1 && m === 'GET') {
        const categoryId = q.get('category_id')
        return json(await repo.listExpenses(ledgerId, {
          from: date(q.get('from'), 'from', true),
          to: date(q.get('to'), 'to', true),
          categoryId: categoryId ? uuid(categoryId, 'category_id') : undefined,
          q: q.get('q')?.trim() || undefined,
        }))
      }
      if (seg.length === 1 && m === 'POST') {
        const b = await body(req)
        const categoryId = uuid(b.category_id, 'categoría')
        if (!(await repo.ownsCategory(ledgerId, categoryId))) throw new HttpError(400, 'Categoría no encontrada')
        const expense = await repo.createExpense(ledgerId, {
          category_id: categoryId,
          amount: money(b.amount, 'monto')!,
          date: date(b.date, 'fecha', true) ?? localToday(now()),
          description: str(b.description ?? '', 'descripción', { max: 140 })!,
          payment_method: oneOf(b.payment_method ?? 'efectivo', PAYMENT, 'método de pago')!,
          created_by: userId,
        })
        return json(expense, 201)
      }
      if (seg.length === 2) {
        const id = uuid(seg[1], 'id')
        if (m === 'PATCH') {
          const b = await body(req)
          let categoryId: string | undefined
          if (b.category_id !== undefined) {
            categoryId = uuid(b.category_id, 'categoría')
            if (!(await repo.ownsCategory(ledgerId, categoryId))) throw new HttpError(400, 'Categoría no encontrada')
          }
          const expense = await repo.updateExpense(ledgerId, id, {
            category_id: categoryId,
            amount: money(b.amount, 'monto', { optional: true }),
            date: date(b.date, 'fecha', true),
            description: str(b.description, 'descripción', { max: 140, optional: true }),
            payment_method: oneOf(b.payment_method, PAYMENT, 'método de pago', true),
          })
          if (!expense) throw new HttpError(404, 'Gasto no encontrado')
          return json(expense)
        }
        if (m === 'DELETE') {
          if (!(await repo.deleteExpense(ledgerId, id))) throw new HttpError(404, 'Gasto no encontrado')
          return json({ ok: true })
        }
      }
    }

    if (seg[0] === 'incomes') {
      if (seg.length === 1 && m === 'GET') {
        return json(await repo.listIncomes(ledgerId, { from: date(q.get('from'), 'from', true), to: date(q.get('to'), 'to', true) }))
      }
      if (seg.length === 1 && m === 'POST') {
        const b = await body(req)
        return json(await repo.createIncome(ledgerId, {
          amount: money(b.amount, 'monto')!,
          date: date(b.date, 'fecha', true) ?? localToday(now()),
          description: str(b.description ?? '', 'descripción', { max: 140 })!,
          created_by: userId,
        }), 201)
      }
      if (seg.length === 2 && m === 'DELETE') {
        if (!(await repo.deleteIncome(ledgerId, uuid(seg[1], 'id')))) throw new HttpError(404, 'Ingreso no encontrado')
        return json({ ok: true })
      }
    }

    if (seg[0] === 'budgets') {
      if (seg.length === 1 && m === 'GET') {
        return json(await repo.listBudgets(ledgerId, int(q.get('year'), 'year', 2000, 2100), int(q.get('month'), 'month', 1, 12)))
      }
      if (seg.length === 1 && m === 'PUT') {
        const b = await body(req)
        const categoryId = uuid(b.category_id, 'categoría')
        if (!(await repo.ownsCategory(ledgerId, categoryId))) throw new HttpError(400, 'Categoría no encontrada')
        return json(await repo.upsertBudget(ledgerId, {
          category_id: categoryId,
          year: int(String(b.year), 'año', 2000, 2100),
          month: int(String(b.month), 'mes', 1, 12),
          limit_amount: money(b.limit_amount, 'límite', { allowZero: true })!,
        }))
      }
      if (seg[1] === 'copy' && m === 'POST') {
        const b = await body(req)
        const copied = await repo.copyBudgets(
          ledgerId,
          { year: int(String(b.from_year), 'año origen', 2000, 2100), month: int(String(b.from_month), 'mes origen', 1, 12) },
          { year: int(String(b.to_year), 'año destino', 2000, 2100), month: int(String(b.to_month), 'mes destino', 1, 12) },
        )
        return json({ copied })
      }
      if (seg.length === 2 && m === 'DELETE') {
        if (!(await repo.deleteBudget(ledgerId, uuid(seg[1], 'id')))) throw new HttpError(404, 'Presupuesto no encontrado')
        return json({ ok: true })
      }
    }

    // ---------- Importación (extractos y hojas de cálculo) ----------
    if (path === '/import' && m === 'POST') {
      const b = await body(req)
      const expensesIn = Array.isArray(b.expenses) ? b.expenses : []
      const incomesIn = Array.isArray(b.incomes) ? b.incomes : []
      const budgetsIn = Array.isArray(b.budgets) ? b.budgets : []
      if (expensesIn.length + incomesIn.length + budgetsIn.length === 0) throw new HttpError(400, 'No hay nada para importar')
      if (expensesIn.length + incomesIn.length + budgetsIn.length > MAX_IMPORT) throw new HttpError(400, `Máximo ${MAX_IMPORT} registros por importación`)
      const owned = await repo.categoryIds(ledgerId)
      const cat = (v: unknown, i: number) => {
        const id = uuid(v, `categoría (fila ${i + 1})`)
        if (!owned.has(id)) throw new HttpError(400, `Categoría no encontrada (fila ${i + 1})`)
        return id
      }
      const ref = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null)
      const expenses = expensesIn.map((e: any, i: number) => ({
        category_id: cat(e?.category_id, i),
        amount: money(e?.amount, `monto (fila ${i + 1})`)!,
        date: date(e?.date, `fecha (fila ${i + 1})`)!,
        description: str(e?.description ?? '', 'descripción', { max: 140 })!,
        payment_method: oneOf(e?.payment_method ?? 'otro', PAYMENT, 'método de pago')!,
        import_ref: ref(e?.import_ref),
      }))
      const incomes = incomesIn.map((e: any, i: number) => ({
        amount: money(e?.amount, `monto (fila ${i + 1})`)!,
        date: date(e?.date, `fecha (fila ${i + 1})`)!,
        description: str(e?.description ?? '', 'descripción', { max: 140 })!,
        import_ref: ref(e?.import_ref),
      }))
      const budgets = budgetsIn.map((e: any, i: number) => ({
        category_id: cat(e?.category_id, i),
        year: int(String(e?.year), 'año', 2000, 2100),
        month: int(String(e?.month), 'mes', 1, 12),
        limit_amount: money(e?.limit_amount, `límite (fila ${i + 1})`, { allowZero: true })!,
      }))
      const [ei, ii, bi] = [
        await repo.bulkInsertExpenses(ledgerId, userId, expenses),
        await repo.bulkInsertIncomes(ledgerId, userId, incomes),
        await repo.bulkUpsertBudgets(ledgerId, budgets),
      ]
      return json({
        expenses: { inserted: ei, skipped: expenses.length - ei },
        incomes: { inserted: ii, skipped: incomes.length - ii },
        budgets: { saved: bi },
      })
    }

    // Descarga un Google Sheet / Excel de Drive compartido por enlace (el navegador no puede por CORS).
    if (path === '/import/sheet' && m === 'GET') {
      const id = googleFileId(q.get('url') ?? '')
      if (!id) throw new HttpError(400, 'Pega un enlace de Google Sheets o Google Drive')
      const bytes = await downloadGoogleSheet(id, deps.fetchSheet)
      return new Response(bytes, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })
    }

    // Empezar de cero: solo sobre las finanzas propias.
    if (path === '/reset' && m === 'POST') {
      if (ledgerId !== userId) throw new HttpError(403, 'Solo puedes borrar tus propias finanzas')
      const b = await body(req)
      if (b.confirm !== 'BORRAR') throw new HttpError(400, 'Escribe BORRAR para confirmar')
      return json(await repo.resetData(userId, b.reset_categories === true))
    }

    if (path === '/summary' && m === 'GET') {
      const year = int(q.get('year'), 'year', 2000, 2100)
      const month = int(q.get('month'), 'month', 1, 12)
      // Periodo personalizado (p. ej. del 25 al 24); el presupuesto es el de year/month
      const from = date(q.get('from') ?? undefined, 'desde', true)
      const to = date(q.get('to') ?? undefined, 'hasta', true)
      if ((from && !to) || (!from && to)) throw new HttpError(400, 'Indica desde y hasta')
      if (from && to && (from > to || daysBetween(from, to) > 92)) throw new HttpError(400, 'El periodo debe ir de una fecha a otra posterior, máximo 3 meses')
      const range = from && to ? { from, to } : monthRange(year, month)
      const [user, categories, expenses, incomes, budgets] = await Promise.all([
        repo.getUser(ledgerId),
        repo.listCategories(ledgerId),
        repo.listExpenses(ledgerId, range),
        repo.listIncomes(ledgerId, range),
        repo.listBudgets(ledgerId, year, month),
      ])
      return json(buildMonthSummary({ year, month, ...range, categories, expenses, incomes, budgets, savingsGoal: user!.monthly_savings_goal }))
    }

    throw new HttpError(404, 'Ruta no encontrada')
  }

  return async function handle(req: Request): Promise<Response> {
    try {
      return await route(req)
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status)
      console.error('[api] error inesperado', err)
      return json({ error: 'Error interno del servidor' }, 500)
    }
  }
}
