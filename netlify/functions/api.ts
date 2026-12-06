// Netlify Function: expone la API en /api/* usando Netlify Database (PostgreSQL).
import type { Config } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import { getStore } from '@netlify/blobs'
import { randomBytes } from 'node:crypto'
import { createApi } from '../../server/api'
import { createRepo } from '../../server/repo'

let handler: Promise<(req: Request) => Promise<Response>> | null = null

/**
 * Secreto para firmar los JWT. Usa JWT_SECRET si está definido; si no, genera uno aleatorio
 * la primera vez y lo guarda en Netlify Blobs, así el despliegue no requiere configuración manual.
 */
async function resolveJwtSecret(): Promise<string> {
  const fromEnv = process.env.JWT_SECRET
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres')
    return fromEnv
  }
  const store = getStore('finanzapp-config')
  const existing = await store.get('jwt-secret', { type: 'text', consistency: 'strong' })
  if (existing) return existing
  await store.set('jwt-secret', randomBytes(48).toString('base64'), { onlyIfNew: true })
  // Relee por si otra instancia lo creó al mismo tiempo.
  return (await store.get('jwt-secret', { type: 'text', consistency: 'strong' }))!
}

function getHandler() {
  handler ??= (async () => {
    const jwtSecret = await resolveJwtSecret()
    const db = getDatabase()
    return createApi({ repo: createRepo(db.pool), jwtSecret })
  })().catch((err) => {
    handler = null
    throw err
  })
  return handler
}

export default async (req: Request) => {
  try {
    return await (await getHandler())(req)
  } catch (err) {
    console.error('[api] configuración inválida', err)
    return Response.json({ error: 'Servicio no configurado' }, { status: 503 })
  }
}

export const config: Config = { path: '/api/*' }
