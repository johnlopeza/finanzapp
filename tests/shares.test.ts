// Compartir finanzas entre usuarios (p. ej. pareja): permisos, edición y revocación.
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

describe('compartir finanzas', () => {
  it('flujo completo: invitar, ver, editar, revocar', async () => {
    const john = await register('john@pareja.com', 'John')
    const ana = await register('ana@pareja.com', 'Ana')
    const intruso = await register('intruso@pareja.com', 'Intruso')

    // Antes de compartir, Ana no puede acceder
    expect((await call('GET', '/expenses', { token: ana.token, ledger: john.id })).status).toBe(403)

    // John comparte con Ana (por correo, sin importar mayúsculas)
    const inv = await call('POST', '/shares', { token: john.token, body: { email: 'ANA@pareja.com' } })
    expect(inv.status).toBe(201)
    expect(inv.data.members.map((m: any) => m.name)).toEqual(['Ana'])
    expect((await call('POST', '/shares', { token: john.token, body: { email: 'ana@pareja.com' } })).status).toBe(409)
    expect((await call('POST', '/shares', { token: john.token, body: { email: 'nadie@pareja.com' } })).status).toBe(404)
    expect((await call('POST', '/shares', { token: john.token, body: { email: 'john@pareja.com' } })).status).toBe(400)

    const anaShares = (await call('GET', '/shares', { token: ana.token })).data
    expect(anaShares.sharedWithMe).toMatchObject([{ id: john.id, name: 'John', email: 'john@pareja.com' }])

    // Ana registra un gasto en las finanzas de John, usando las categorías de John
    const johnCats = (await call('GET', '/categories', { token: ana.token, ledger: john.id })).data
    const food = johnCats.find((c: any) => c.name === 'Alimentación')
    const e = await call('POST', '/expenses', { token: ana.token, ledger: john.id, body: { category_id: food.id, amount: 50_000, description: 'Mercado' } })
    expect(e.status).toBe(201)
    expect(e.data).toMatchObject({ created_by: ana.id, created_by_name: 'Ana' })
    // John también lo registra; ambos aparecen y se sabe quién registró cada uno
    await call('POST', '/expenses', { token: john.token, body: { category_id: food.id, amount: 30_000 } })
    const list = (await call('GET', '/expenses', { token: john.token })).data
    expect(list.map((x: any) => x.created_by_name).sort()).toEqual(['Ana', 'John'])

    // Ana puede editar presupuestos e ingresos de John
    expect((await call('PUT', '/budgets', { token: ana.token, ledger: john.id, body: { category_id: food.id, year: 2026, month: 12, limit_amount: 100_000 } })).status).toBe(200)
    await call('POST', '/incomes', { token: ana.token, ledger: john.id, body: { amount: 1_000_000 } })
    const s = (await call('GET', '/summary?year=2026&month=12', { token: john.token })).data
    expect(s).toMatchObject({ spent: 80_000, income: 1_000_000 })
    expect(s.byCategory.find((c: any) => c.category.id === food.id).status).toBe('warning')

    // Las finanzas propias de Ana siguen separadas
    expect((await call('GET', '/expenses', { token: ana.token })).data).toHaveLength(0)
    // Ana no puede usar una categoría suya en las finanzas de John
    const [anaCat] = (await call('GET', '/categories', { token: ana.token })).data
    expect((await call('POST', '/expenses', { token: ana.token, ledger: john.id, body: { category_id: anaCat.id, amount: 1 } })).status).toBe(400)
    // El intruso no tiene acceso, y una cabecera basura se rechaza
    expect((await call('GET', '/summary?year=2026&month=12', { token: intruso.token, ledger: john.id })).status).toBe(403)
    expect((await call('GET', '/expenses', { token: intruso.token, ledger: 'basura' })).status).toBe(403)
    // Compartir no es recíproco: John no ve lo de Ana
    expect((await call('GET', '/expenses', { token: john.token, ledger: ana.id })).status).toBe(403)
    // /me siempre es el perfil propio, aunque se envíe X-Ledger
    expect((await call('GET', '/me', { token: ana.token, ledger: john.id })).data.name).toBe('Ana')

    // John revoca el acceso
    const rev = await call('DELETE', `/shares/members/${ana.id}`, { token: john.token })
    expect(rev.data.members).toHaveLength(0)
    expect((await call('GET', '/expenses', { token: ana.token, ledger: john.id })).status).toBe(403)
    // Los gastos registrados por Ana se conservan
    expect((await call('GET', '/expenses', { token: john.token })).data).toHaveLength(2)
  })

  it('el invitado puede salirse de unas finanzas compartidas', async () => {
    const a = await register('a@salir.com', 'A')
    const b = await register('b@salir.com', 'B')
    await call('POST', '/shares', { token: a.token, body: { email: 'b@salir.com' } })
    const left = await call('DELETE', `/shares/shared/${a.id}`, { token: b.token })
    expect(left.status).toBe(200)
    expect(left.data.sharedWithMe).toHaveLength(0)
    expect((await call('GET', '/expenses', { token: b.token, ledger: a.id })).status).toBe(403)
  })
})
