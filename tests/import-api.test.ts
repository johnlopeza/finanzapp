// API de importación masiva y "empezar de cero".
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApi } from '../server/api'
import { createRepo } from '../server/repo'
import { createTestDb } from './helpers/db'

let db: Awaited<ReturnType<typeof createTestDb>>
let api: (req: Request) => Promise<Response>
beforeAll(async () => {
  db = await createTestDb()
  api = createApi({ repo: createRepo(db.pool), jwtSecret: 'x'.repeat(40), now: () => new Date(2026, 11, 6, 10) })
})
afterAll(async () => db?.destroy())

async function call(method: string, path: string, opts: { token?: string; ledger?: string; body?: unknown } = {}) {
  const res = await api(new Request(`http://localhost/api${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.ledger ? { 'x-ledger': opts.ledger } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }))
  return { status: res.status, data: await res.json() }
}
async function register(email: string, name: string) {
  const r = await call('POST', '/auth/register', { body: { email, password: 'clave-segura-1', name } })
  return { token: r.data.token as string, id: r.data.user.id as string }
}

describe('importación', () => {
  it('importa gastos, ingresos y presupuestos sin duplicar', async () => {
    const u = await register('imp@test.com', 'Imp')
    const cats = (await call('GET', '/categories', { token: u.token })).data
    const food = cats.find((c: any) => c.name === 'Alimentación')
    const payload = {
      expenses: [
        { category_id: food.id, amount: 120000, date: '2026-11-03', description: 'Exito', payment_method: 'debito', import_ref: 'dav:a' },
        { category_id: food.id, amount: 120000, date: '2026-11-03', description: 'Exito', payment_method: 'debito', import_ref: 'dav:a:2' },
      ],
      incomes: [{ amount: 3500000, date: '2026-11-05', description: 'Nómina', import_ref: 'dav:n' }],
      budgets: [{ category_id: food.id, year: 2026, month: 12, limit_amount: 900000 }],
    }
    const r1 = await call('POST', '/import', { token: u.token, body: payload })
    expect(r1.status).toBe(200)
    expect(r1.data).toEqual({ expenses: { inserted: 2, skipped: 0 }, incomes: { inserted: 1, skipped: 0 }, budgets: { saved: 1 } })
    const r2 = await call('POST', '/import', { token: u.token, body: { ...payload, budgets: [{ ...payload.budgets[0], limit_amount: 950000 }] } })
    expect(r2.data).toEqual({ expenses: { inserted: 0, skipped: 2 }, incomes: { inserted: 0, skipped: 1 }, budgets: { saved: 1 } })
    expect((await call('GET', '/expenses', { token: u.token })).data).toHaveLength(2)
    const budgets = (await call('GET', '/budgets?year=2026&month=12', { token: u.token })).data
    expect(budgets.find((b: any) => b.category_id === food.id).limit_amount).toBe(950000)
    // Sin import_ref sí se pueden repetir (registro manual)
    const noRef = { expenses: [{ category_id: food.id, amount: 1000, date: '2026-11-04' }] }
    await call('POST', '/import', { token: u.token, body: noRef })
    expect((await call('POST', '/import', { token: u.token, body: noRef })).data.expenses.inserted).toBe(1)
  })

  it('valida filas y no acepta categorías de otra persona', async () => {
    const a = await register('a-imp@test.com', 'A')
    const b = await register('b-imp@test.com', 'B')
    const bCat = (await call('GET', '/categories', { token: b.token })).data[0]
    const r = await call('POST', '/import', { token: a.token, body: { expenses: [{ category_id: bCat.id, amount: 10, date: '2026-11-01' }] } })
    expect(r.status).toBe(400)
    expect(r.data.error).toMatch(/Categoría no encontrada/)
    expect((await call('POST', '/import', { token: a.token, body: {} })).status).toBe(400)
    const aCat = (await call('GET', '/categories', { token: a.token })).data[0]
    expect((await call('POST', '/import', { token: a.token, body: { expenses: [{ category_id: aCat.id, amount: -5, date: '2026-11-01' }] } })).status).toBe(400)
    expect((await call('GET', '/expenses', { token: a.token })).data).toHaveLength(0)
  })

  it('en finanzas compartidas importa al dueño; reset solo sobre las propias', async () => {
    const owner = await register('own-imp@test.com', 'Owner')
    const member = await register('mem-imp@test.com', 'Member')
    await call('POST', '/shares', { token: owner.token, body: { email: 'mem-imp@test.com' } })
    const cat = (await call('GET', '/categories', { token: member.token, ledger: owner.id })).data[0]
    const r = await call('POST', '/import', { token: member.token, ledger: owner.id, body: { expenses: [{ category_id: cat.id, amount: 5000, date: '2026-11-02', import_ref: 'x' }] } })
    expect(r.data.expenses.inserted).toBe(1)
    const list = (await call('GET', '/expenses', { token: owner.token })).data
    expect(list[0]).toMatchObject({ created_by: member.id })
    expect((await call('POST', '/reset', { token: member.token, ledger: owner.id, body: { confirm: 'BORRAR' } })).status).toBe(403)
    expect((await call('GET', '/expenses', { token: owner.token })).data).toHaveLength(1)
  })

  it('empezar de cero borra datos y opcionalmente restablece categorías', async () => {
    const u = await register('reset@test.com', 'Reset')
    const cats = (await call('GET', '/categories', { token: u.token })).data
    await call('POST', '/categories', { token: u.token, body: { name: 'Mascotas', icon: '🐶', color: '#000000', type: 'variable' } })
    await call('POST', '/expenses', { token: u.token, body: { category_id: cats[0].id, amount: 1000 } })
    await call('POST', '/incomes', { token: u.token, body: { amount: 1000 } })
    expect((await call('POST', '/reset', { token: u.token, body: { confirm: 'borrar' } })).status).toBe(400)
    expect((await call('POST', '/reset', { token: u.token, body: { confirm: 'BORRAR' } })).status).toBe(200)
    expect((await call('GET', '/expenses', { token: u.token })).data).toHaveLength(0)
    expect((await call('GET', '/incomes', { token: u.token })).data).toHaveLength(0)
    let now = (await call('GET', '/categories', { token: u.token })).data
    expect(now.some((c: any) => c.name === 'Mascotas')).toBe(true)
    await call('POST', '/reset', { token: u.token, body: { confirm: 'BORRAR', reset_categories: true } })
    now = (await call('GET', '/categories', { token: u.token })).data
    expect(now.some((c: any) => c.name === 'Mascotas')).toBe(false)
    expect(now.map((c: any) => c.name).sort()).toEqual(cats.map((c: any) => c.name).sort())
  })

  it('descarga de Sheet exige un enlace de Google', async () => {
    const u = await register('sheet@test.com', 'S')
    const r = await call('GET', `/import/sheet?url=${encodeURIComponent('https://example.com/x')}`, { token: u.token })
    expect(r.status).toBe(400)
  })
})
