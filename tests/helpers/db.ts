// Base de datos PostgreSQL real para pruebas de integración.
// Usa TEST_DATABASE_URL (por defecto un Postgres local) y aplica las migraciones en un esquema aislado.
import pg from 'pg'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = join(__dirname, '../../netlify/database/migrations')

export async function createTestDb() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/finanzapp_test'
  const schema = `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`CREATE SCHEMA ${schema}`)
  await admin.end()
  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 })
  for (const name of readdirSync(MIGRATIONS).sort()) {
    const p = join(MIGRATIONS, name)
    const file = statSync(p).isDirectory() ? join(p, 'migration.sql') : p
    await pool.query(readFileSync(file, 'utf8'))
  }
  return {
    pool,
    async destroy() {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`)
      await pool.end()
    },
  }
}
