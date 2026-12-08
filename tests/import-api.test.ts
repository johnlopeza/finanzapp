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

  it('descarga de Google Sheets: privada, no encontrada y pública', async () => {
    const seen: string[] = []
    let behavior: 'private' | 'missing' | 'xlsx-office' = 'private'
    const fake = async (url: string) => {
      seen.push(url)
      if (behavior === 'private') return Object.defineProperty(new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }), 'url', { value: 'https://accounts.google.com/ServiceLogin?continue=x' })
      if (behavior === 'missing') return Object.defineProperty(new Response('no', { status: 404 }), 'url', { value: url })
      // Archivo .xlsx subido a Drive: la exportación de Sheets falla y la descarga directa funciona
      if (url.includes('/export?')) return Object.defineProperty(new Response('x', { status: 400 }), 'url', { value: url })
      return Object.defineProperty(new Response(new Uint8Array([0x50, 0x4b, 3, 4, 9]), { headers: { 'content-type': 'application/octet-stream' } }), 'url', { value: url })
    }
    const api2 = createApi({ repo: createRepo(db.pool), jwtSecret: 'x'.repeat(40), fetchSheet: fake })
    const reg = await api2(new Request('http://localhost/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'gs@test.com', password: 'clave-segura-1', name: 'G' }) }))
    const token = (await reg.json()).token
    const get = (u: string) => api2(new Request(`http://localhost/api/import/sheet?url=${encodeURIComponent(u)}`, { headers: { authorization: `Bearer ${token}` } }))
    const link = 'https://docs.google.com/spreadsheets/d/1zAbCdEfGhIjKlMnOp/edit?usp=drivesdk&rtpof=true'

    let r = await get(link)
    expect(r.status).toBe(422)
    expect((await r.json()).error).toMatch(/privada.*Cualquier persona con el enlace/)
    behavior = 'missing'
    expect((await get(link)).status).toBe(404)
    behavior = 'xlsx-office'
    seen.length = 0
    r = await get(link)
    expect(r.status).toBe(200)
    expect(new Uint8Array(await r.arrayBuffer())[0]).toBe(0x50)
    expect(seen[0]).toContain('/spreadsheets/d/1zAbCdEfGhIjKlMnOp/export?format=xlsx')
    expect(seen[1]).toContain('drive.usercontent.google.com/download?id=1zAbCdEfGhIjKlMnOp')
  })

  it('periodo personalizado: día de inicio en el perfil y resumen por rango', async () => {
    const u = await register('periodo@test.com', 'P')
    expect((await call('GET', '/me', { token: u.token })).data.period_start_day).toBe(1)
    expect((await call('PATCH', '/me', { token: u.token, body: { period_start_day: 25 } })).data.period_start_day).toBe(25)
    expect((await call('PATCH', '/me', { token: u.token, body: { period_start_day: 31 } })).status).toBe(400)
    const cat = (await call('GET', '/categories', { token: u.token })).data[0]
    for (const [date, amount] of [['2026-11-24', 1], ['2026-11-25', 10], ['2026-12-24', 20], ['2026-12-25', 100]] as const) {
      await call('POST', '/expenses', { token: u.token, body: { category_id: cat.id, amount, date } })
    }
    await call('PUT', '/budgets', { token: u.token, body: { category_id: cat.id, year: 2026, month: 12, limit_amount: 40 } })
    const s = (await call('GET', '/summary?year=2026&month=12&from=2026-11-25&to=2026-12-24', { token: u.token })).data
    expect(s).toMatchObject({ from: '2026-11-25', to: '2026-12-24', spent: 30, budgetTotal: 40 })
    const cal = (await call('GET', '/summary?year=2026&month=12', { token: u.token })).data
    expect(cal).toMatchObject({ from: '2026-12-01', to: '2026-12-31', spent: 120 })
    expect((await call('GET', '/summary?year=2026&month=12&from=2026-12-10', { token: u.token })).status).toBe(400)
    expect((await call('GET', '/summary?year=2026&month=12&from=2026-12-10&to=2026-12-01', { token: u.token })).status).toBe(400)
    expect((await call('GET', '/summary?year=2026&month=12&from=2026-01-01&to=2026-12-01', { token: u.token })).status).toBe(400)
  })

  it('descarga de Sheet exige un enlace de Google', async () => {
    const u = await register('sheet@test.com', 'S')
    const r = await call('GET', `/import/sheet?url=${encodeURIComponent('https://example.com/x')}`, { token: u.token })
    expect(r.status).toBe(400)
  })
})
