// Pruebas de integración de la API contra PostgreSQL real (mismas migraciones que producción).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApi } from '../server/api'
import { createRepo } from '../server/repo'
import { hashPassword, signToken, verifyPassword, verifyToken } from '../server/auth'
import { createTestDb } from './helpers/db'

const SECRET = 'test-secret-test-secret-test-secret-123'
let db: Awaited<ReturnType<typeof createTestDb>>
let api: (req: Request) => Promise<Response>

beforeAll(async () => {
  db = await createTestDb()
  api = createApi({ repo: createRepo(db.pool), jwtSecret: SECRET, now: () => new Date(2026, 11, 6, 10) })
})
afterAll(async () => db?.destroy())

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await api(
    new Request(`http://localhost/api${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  )
  return { status: res.status, data: await res.json() }
}

async function register(email: string) {
  const r = await call('POST', '/auth/register', { body: { email, password: 'clave-segura-1', name: 'Prueba' } })
  expect(r.status).toBe(201)
  return r.data.token as string
}

describe('auth (unitario)', () => {
  it('hash y verificación de contraseña', async () => {
    const h = await hashPassword('secreto123')
    expect(h).not.toContain('secreto123')
    expect(await verifyPassword('secreto123', h)).toBe(true)
    expect(await verifyPassword('otro', h)).toBe(false)
  })
  it('token firmado, manipulado y expirado', () => {
    const t = signToken('u1', SECRET, 0)
    expect(verifyToken(t, SECRET, 1000)).toBe('u1')
    expect(verifyToken(t, 'otro-secreto', 1000)).toBeNull()
    expect(verifyToken(t.slice(0, -2) + 'xx', SECRET, 1000)).toBeNull()
    expect(verifyToken(t, SECRET, 31 * 24 * 3600 * 1000)).toBeNull()
  })
})

describe('creación de usuario', () => {
  it('registra, crea categorías por defecto y permite iniciar sesión', async () => {
    const reg = await call('POST', '/auth/register', {
      body: { email: '  Ana@Correo.com ', password: 'clave-segura-1', name: 'Ana' },
    })
    expect(reg.status).toBe(201)
    expect(reg.data.user).toMatchObject({ email: 'ana@correo.com', name: 'Ana', currency: 'COP' })
    expect(reg.data.user.password_hash).toBeUndefined()

    const cats = await call('GET', '/categories', { token: reg.data.token })
    expect(cats.data.length).toBeGreaterThanOrEqual(8)
    expect(cats.data.slice(0, 3).map((c: any) => c.name)).toEqual(['Vivienda', 'Alimentación', 'Transporte'])

    const login = await call('POST', '/auth/login', { body: { email: 'ANA@correo.com', password: 'clave-segura-1' } })
    expect(login.status).toBe(200)
    expect(login.data.user.password_hash).toBeUndefined()
    const me = await call('GET', '/me', { token: login.data.token })
    expect(me.data.email).toBe('ana@correo.com')
  })

  it('rechaza correo duplicado, contraseña corta y credenciales erróneas', async () => {
    await register('dup@correo.com')
    expect((await call('POST', '/auth/register', { body: { email: 'dup@correo.com', password: 'clave-segura-1', name: 'X' } })).status).toBe(409)
    expect((await call('POST', '/auth/register', { body: { email: 'n@correo.com', password: 'corta', name: 'X' } })).status).toBe(400)
    expect((await call('POST', '/auth/register', { body: { email: 'no-es-correo', password: 'clave-segura-1', name: 'X' } })).status).toBe(400)
    expect((await call('POST', '/auth/login', { body: { email: 'dup@correo.com', password: 'mala-clave' } })).status).toBe(401)
    expect((await call('POST', '/auth/login', { body: { email: 'nadie@correo.com', password: 'x' } })).status).toBe(401)
  })

  it('protege rutas privadas', async () => {
    expect((await call('GET', '/me')).status).toBe(401)
    expect((await call('GET', '/me', { token: 'basura' })).status).toBe(401)
  })
})

describe('registro de gasto y presupuesto restante', () => {
  it('flujo completo del mes', async () => {
    const token = await register('flujo@correo.com')
    const cats = (await call('GET', '/categories', { token })).data
    const food = cats.find((c: any) => c.name === 'Alimentación')
    const transport = cats.find((c: any) => c.name === 'Transporte')

    await call('PATCH', '/me', { token, body: { monthly_savings_goal: 500_000 } })
    await call('POST', '/incomes', { token, body: { amount: 2_500_000, date: '2026-12-01', description: 'Salario' } })

    // Presupuestos
    let r = await call('PUT', '/budgets', { token, body: { category_id: food.id, year: 2026, month: 12, limit_amount: 600_000 } })
    expect(r.status).toBe(200)
    // upsert: actualiza en lugar de duplicar
    r = await call('PUT', '/budgets', { token, body: { category_id: food.id, year: 2026, month: 12, limit_amount: 500_000 } })
    await call('PUT', '/budgets', { token, body: { category_id: transport.id, year: 2026, month: 12, limit_amount: 100_000 } })
    expect((await call('GET', '/budgets?year=2026&month=12', { token })).data).toHaveLength(2)

    // Gastos (fecha por defecto = hoy)
    r = await call('POST', '/expenses', { token, body: { category_id: food.id, amount: '150000.50', description: 'Mercado', payment_method: 'debito' } })
    expect(r.status).toBe(201)
    expect(r.data).toMatchObject({ amount: 150000.5, date: '2026-12-06', payment_method: 'debito' })
    await call('POST', '/expenses', { token, body: { category_id: food.id, amount: 280_000, date: '2026-12-03' } })
    const taxi = await call('POST', '/expenses', { token, body: { category_id: transport.id, amount: 130_000, date: '2026-12-04' } })
    await call('POST', '/expenses', { token, body: { category_id: food.id, amount: 99_999, date: '2026-11-28' } })

    const s = (await call('GET', '/summary?year=2026&month=12', { token })).data
    expect(s.income).toBe(2_500_000)
    expect(s.spent).toBe(560_000.5)
    expect(s.savings).toBe(1_939_999.5)
    expect(s.savingsProgress).toBe(1)
    expect(s.budgetTotal).toBe(600_000)
    expect(s.budgetRemaining).toBe(39_999.5)
    const foodSum = s.byCategory.find((c: any) => c.category.id === food.id)
    expect(foodSum).toMatchObject({ spent: 430_000.5, remaining: 69_999.5, status: 'warning' })
    expect(s.byCategory.find((c: any) => c.category.id === transport.id).status).toBe('over')

    // Editar y borrar gasto recalcula
    await call('PATCH', `/expenses/${taxi.data.id}`, { token, body: { amount: 60_000 } })
    let s2 = (await call('GET', '/summary?year=2026&month=12', { token })).data
    expect(s2.byCategory.find((c: any) => c.category.id === transport.id)).toMatchObject({ remaining: 40_000, status: 'ok' })
    await call('DELETE', `/expenses/${taxi.data.id}`, { token })
    s2 = (await call('GET', '/summary?year=2026&month=12', { token })).data
    expect(s2.spent).toBe(430_000.5)

    // Filtros del historial
    const nov = (await call('GET', '/expenses?from=2026-11-01&to=2026-11-30', { token })).data
    expect(nov).toHaveLength(1)
    const byCat = (await call('GET', `/expenses?category_id=${food.id}&q=merc`, { token })).data
    expect(byCat).toHaveLength(1)

    // Copiar presupuestos al mes siguiente
    const copy = await call('POST', '/budgets/copy', { token, body: { from_year: 2026, from_month: 12, to_year: 2027, to_month: 1 } })
    expect(copy.data.copied).toBe(2)
    // No se puede borrar una categoría con gastos
    expect((await call('DELETE', `/categories/${food.id}`, { token })).status).toBe(409)
  })

  it('valida los datos del gasto', async () => {
    const token = await register('valida@correo.com')
    const [cat] = (await call('GET', '/categories', { token })).data
    expect((await call('POST', '/expenses', { token, body: { category_id: cat.id, amount: 0 } })).status).toBe(400)
    expect((await call('POST', '/expenses', { token, body: { category_id: cat.id, amount: -5 } })).status).toBe(400)
    expect((await call('POST', '/expenses', { token, body: { category_id: cat.id, amount: 'abc' } })).status).toBe(400)
    expect((await call('POST', '/expenses', { token, body: { category_id: cat.id, amount: 10, date: '06/12/2026' } })).status).toBe(400)
    expect((await call('POST', '/expenses', { token, body: { category_id: cat.id, amount: 10, payment_method: 'bitcoin' } })).status).toBe(400)
    expect((await call('POST', '/expenses', { token, body: { amount: 10 } })).status).toBe(400)
  })

  it('aísla los datos entre usuarios', async () => {
    const a = await register('a@aislado.com')
    const b = await register('b@aislado.com')
    const [catA] = (await call('GET', '/categories', { token: a })).data
    const e = await call('POST', '/expenses', { token: a, body: { category_id: catA.id, amount: 10_000 } })
    // B no puede usar la categoría de A, ni ver, editar o borrar el gasto de A
    expect((await call('POST', '/expenses', { token: b, body: { category_id: catA.id, amount: 1 } })).status).toBe(400)
    expect((await call('GET', '/expenses', { token: b })).data).toHaveLength(0)
    expect((await call('PATCH', `/expenses/${e.data.id}`, { token: b, body: { amount: 1 } })).status).toBe(404)
    expect((await call('DELETE', `/expenses/${e.data.id}`, { token: b })).status).toBe(404)
    expect((await call('PUT', '/budgets', { token: b, body: { category_id: catA.id, year: 2026, month: 12, limit_amount: 1 } })).status).toBe(400)
  })

  it('categorías personalizadas', async () => {
    const token = await register('cats@correo.com')
    const c = await call('POST', '/categories', { token, body: { name: 'Mascotas', icon: '🐶', color: '#00b894', type: 'variable' } })
    expect(c.status).toBe(201)
    expect((await call('POST', '/categories', { token, body: { name: 'Mascotas' } })).status).toBe(409)
    expect((await call('PATCH', `/categories/${c.data.id}`, { token, body: { type: 'fijo' } })).data.type).toBe('fijo')
    expect((await call('DELETE', `/categories/${c.data.id}`, { token })).status).toBe(200)
  })
})
