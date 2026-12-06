// Plugin de Vite para desarrollo local: sirve /api/* con la misma API que la Netlify Function,
// conectada a un PostgreSQL local (DATABASE_URL). En producción esto lo hace netlify/functions/api.ts.
import type { Plugin } from 'vite'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

async function migrate(pool: import('pg').Pool, dir: string) {
  await pool.query(`CREATE TABLE IF NOT EXISTS _dev_migrations (name TEXT PRIMARY KEY)`)
  for (const name of readdirSync(dir).sort()) {
    const { rows } = await pool.query(`SELECT 1 FROM _dev_migrations WHERE name = $1`, [name])
    if (rows.length) continue
    const p = join(dir, name)
    await pool.query(readFileSync(statSync(p).isDirectory() ? join(p, 'migration.sql') : p, 'utf8'))
    await pool.query(`INSERT INTO _dev_migrations (name) VALUES ($1)`, [name])
  }
}

export function devApi(): Plugin {
  return {
    name: 'finanzapp-dev-api',
    apply: 'serve',
    async configureServer(server) {
      const url = process.env.DATABASE_URL
      if (!url) {
        server.config.logger.warn('[dev-api] DATABASE_URL no definido: /api no estará disponible en local')
        return
      }
      const { default: pg } = await import('pg')
      const { createApi } = await import('../server/api')
      const { createRepo } = await import('../server/repo')
      const pool = new pg.Pool({ connectionString: url })
      await migrate(pool, join(server.config.root, 'netlify/database/migrations'))
      const api = createApi({ repo: createRepo(pool), jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-dev-secret-dev-secret-0000' })
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next()
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        const body = chunks.length ? Buffer.concat(chunks) : undefined
        const request = new Request(`http://localhost${req.url}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
        })
        const response = await api(request)
        res.statusCode = response.status
        response.headers.forEach((v, k) => res.setHeader(k, v))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
    },
  }
}
