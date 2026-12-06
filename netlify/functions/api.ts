// Netlify Function: expone la API en /api/* usando Netlify Database (PostgreSQL).
import type { Config } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import { createApi } from '../../server/api'
import { createRepo } from '../../server/repo'

let handler: ((req: Request) => Promise<Response>) | null = null

function getHandler() {
  if (handler) return handler
  const jwtSecret = process.env.JWT_SECRET
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('Falta la variable de entorno JWT_SECRET (mínimo 32 caracteres)')
  }
  const db = getDatabase()
  handler = createApi({ repo: createRepo(db.pool), jwtSecret })
  return handler
}

export default async (req: Request) => {
  try {
    return await getHandler()(req)
  } catch (err) {
    console.error('[api] configuración inválida', err)
    return Response.json({ error: 'Servicio no configurado' }, { status: 503 })
  }
}

export const config: Config = { path: '/api/*' }
