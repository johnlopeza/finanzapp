// Capa de acceso a datos (PostgreSQL). Todas las consultas filtran por user_id para aislar a cada usuario.
import type { Budget, Category, Expense, Income, PaymentMethod, SharePerson, SharesInfo, User } from '../shared/types'
import { DEFAULT_CATEGORIES } from '../shared/finance'

/** Interfaz mínima compatible con pg.Pool y con el Pool serverless de Neon/Netlify Database. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))
const isoDate = (v: unknown): string => {
  if (v instanceof Date) {
    // Columnas DATE llegan como Date a medianoche local en node-postgres.
    const y = v.getFullYear(), m = String(v.getMonth() + 1).padStart(2, '0'), d = String(v.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return String(v).slice(0, 10)
}
const isoTs = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))

const toUser = (r: any): User => ({
  id: r.id, email: r.email, name: r.name, currency: r.currency,
  monthly_savings_goal: num(r.monthly_savings_goal), period_start_day: Number(r.period_start_day ?? 1), created_at: isoTs(r.created_at),
})
const toCategory = (r: any): Category => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, type: r.type })
const toExpense = (r: any): Expense => ({
  id: r.id, category_id: r.category_id, amount: num(r.amount), date: isoDate(r.date),
  description: r.description, payment_method: r.payment_method, created_at: isoTs(r.created_at),
  created_by: r.created_by ?? null, created_by_name: r.created_by_name ?? null,
})
const toIncome = (r: any): Income => ({
  id: r.id, amount: num(r.amount), date: isoDate(r.date), description: r.description, created_at: isoTs(r.created_at),
  created_by: r.created_by ?? null, created_by_name: r.created_by_name ?? null,
})
const toPerson = (r: any): SharePerson => ({ id: r.id, name: r.name, email: r.email, currency: r.currency, since: isoTs(r.since) })
const toBudget = (r: any): Budget => ({
  id: r.id, category_id: r.category_id, year: Number(r.year), month: Number(r.month), limit_amount: num(r.limit_amount),
})

export function createRepo(db: Queryable) {
  /** Crea las categorías por defecto de un usuario (en orden: las más usadas primero). */
  async function insertDefaultCategories(userId: string) {
    const values: unknown[] = []
    const tuples = DEFAULT_CATEGORIES.map((c, i) => {
      values.push(userId, c.name, c.icon, c.color, c.type, i)
      const b = i * 6
      // created_at escalonado para conservar el orden por defecto
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, NOW() + make_interval(secs => $${b + 6}::int))`
    })
    await db.query(`INSERT INTO categories (user_id, name, icon, color, type, created_at) VALUES ${tuples.join(', ')}`, values)
  }

  return {
    // ---------- Usuarios ----------
    async createUser(u: { email: string; passwordHash: string; name: string; currency: string }): Promise<User | null> {
      const { rows } = await db.query(
        `INSERT INTO users (email, password_hash, name, currency) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING RETURNING *`,
        [u.email, u.passwordHash, u.name, u.currency],
      )
      if (!rows[0]) return null
      const user = toUser(rows[0])
      await insertDefaultCategories(user.id)
      return user
    },
    async findUserByEmail(email: string): Promise<(User & { password_hash: string }) | null> {
      const { rows } = await db.query(`SELECT * FROM users WHERE email = $1`, [email])
      return rows[0] ? { ...toUser(rows[0]), password_hash: rows[0].password_hash } : null
    },
    async getUser(id: string): Promise<User | null> {
      const { rows } = await db.query(`SELECT * FROM users WHERE id = $1`, [id])
      return rows[0] ? toUser(rows[0]) : null
    },
    async updateUser(id: string, p: Partial<Pick<User, 'name' | 'currency' | 'monthly_savings_goal' | 'period_start_day'>>): Promise<User | null> {
      const { rows } = await db.query(
        `UPDATE users SET name = COALESCE($2, name), currency = COALESCE($3, currency),
           monthly_savings_goal = COALESCE($4, monthly_savings_goal),
           period_start_day = COALESCE($5, period_start_day) WHERE id = $1 RETURNING *`,
        [id, p.name ?? null, p.currency ?? null, p.monthly_savings_goal ?? null, p.period_start_day ?? null],
      )
      return rows[0] ? toUser(rows[0]) : null
    },

    // ---------- Categorías ----------
    async listCategories(userId: string): Promise<Category[]> {
      const { rows } = await db.query(`SELECT * FROM categories WHERE user_id = $1 ORDER BY created_at, name`, [userId])
      return rows.map(toCategory)
    },
    async createCategory(userId: string, c: Omit<Category, 'id'>): Promise<Category | null> {
      const { rows } = await db.query(
        `INSERT INTO categories (user_id, name, icon, color, type) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, name) DO NOTHING RETURNING *`,
        [userId, c.name, c.icon, c.color, c.type],
      )
      return rows[0] ? toCategory(rows[0]) : null
    },
    async updateCategory(userId: string, id: string, c: Partial<Omit<Category, 'id'>>): Promise<Category | null> {
      const { rows } = await db.query(
        `UPDATE categories SET name = COALESCE($3, name), icon = COALESCE($4, icon), color = COALESCE($5, color),
           type = COALESCE($6, type) WHERE id = $1 AND user_id = $2 RETURNING *`,
        [id, userId, c.name ?? null, c.icon ?? null, c.color ?? null, c.type ?? null],
      )
      return rows[0] ? toCategory(rows[0]) : null
    },
    async categoryInUse(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`SELECT 1 FROM expenses WHERE user_id = $1 AND category_id = $2 LIMIT 1`, [userId, id])
      return rows.length > 0
    },
    async deleteCategory(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`DELETE FROM categories WHERE id = $1 AND user_id = $2 RETURNING id`, [id, userId])
      return rows.length > 0
    },
    async ownsCategory(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`SELECT 1 FROM categories WHERE id = $1 AND user_id = $2`, [id, userId])
      return rows.length > 0
    },

    // ---------- Gastos ----------
    async listExpenses(userId: string, f: { from?: string; to?: string; categoryId?: string; q?: string } = {}): Promise<Expense[]> {
      const { rows } = await db.query(
        `SELECT e.*, u.name AS created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by
         WHERE e.user_id = $1
           AND ($2::date IS NULL OR e.date >= $2::date)
           AND ($3::date IS NULL OR e.date <= $3::date)
           AND ($4::uuid IS NULL OR e.category_id = $4::uuid)
           AND ($5::text IS NULL OR e.description ILIKE '%' || $5::text || '%')
         ORDER BY e.date DESC, e.created_at DESC LIMIT 1000`,
        [userId, f.from ?? null, f.to ?? null, f.categoryId ?? null, f.q ?? null],
      )
      return rows.map(toExpense)
    },
    async createExpense(userId: string, e: { category_id: string; amount: number; date: string; description: string; payment_method: PaymentMethod; created_by?: string }): Promise<Expense> {
      const { rows } = await db.query(
        `WITH ins AS (
           INSERT INTO expenses (user_id, category_id, amount, date, description, payment_method, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *)
         SELECT ins.*, u.name AS created_by_name FROM ins LEFT JOIN users u ON u.id = ins.created_by`,
        [userId, e.category_id, e.amount, e.date, e.description, e.payment_method, e.created_by ?? null],
      )
      return toExpense(rows[0])
    },
    async updateExpense(userId: string, id: string, e: Partial<Omit<Expense, 'id' | 'created_at'>>): Promise<Expense | null> {
      const { rows } = await db.query(
        `UPDATE expenses SET category_id = COALESCE($3, category_id), amount = COALESCE($4, amount),
           date = COALESCE($5::date, date), description = COALESCE($6, description),
           payment_method = COALESCE($7, payment_method)
         WHERE id = $1 AND user_id = $2 RETURNING *`,
        [id, userId, e.category_id ?? null, e.amount ?? null, e.date ?? null, e.description ?? null, e.payment_method ?? null],
      )
      return rows[0] ? toExpense(rows[0]) : null
    },
    async deleteExpense(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`DELETE FROM expenses WHERE id = $1 AND user_id = $2 RETURNING id`, [id, userId])
      return rows.length > 0
    },

    // ---------- Ingresos ----------
    async listIncomes(userId: string, f: { from?: string; to?: string } = {}): Promise<Income[]> {
      const { rows } = await db.query(
        `SELECT i.*, u.name AS created_by_name FROM incomes i LEFT JOIN users u ON u.id = i.created_by
         WHERE i.user_id = $1 AND ($2::date IS NULL OR i.date >= $2::date)
           AND ($3::date IS NULL OR i.date <= $3::date) ORDER BY i.date DESC, i.created_at DESC`,
        [userId, f.from ?? null, f.to ?? null],
      )
      return rows.map(toIncome)
    },
    async createIncome(userId: string, i: { amount: number; date: string; description: string; created_by?: string }): Promise<Income> {
      const { rows } = await db.query(
        `INSERT INTO incomes (user_id, amount, date, description, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [userId, i.amount, i.date, i.description, i.created_by ?? null],
      )
      return toIncome(rows[0])
    },
    async deleteIncome(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`DELETE FROM incomes WHERE id = $1 AND user_id = $2 RETURNING id`, [id, userId])
      return rows.length > 0
    },

    // ---------- Presupuestos ----------
    async listBudgets(userId: string, year: number, month: number): Promise<Budget[]> {
      const { rows } = await db.query(`SELECT * FROM budgets WHERE user_id = $1 AND year = $2 AND month = $3`, [userId, year, month])
      return rows.map(toBudget)
    },
    async upsertBudget(userId: string, b: Omit<Budget, 'id'>): Promise<Budget> {
      const { rows } = await db.query(
        `INSERT INTO budgets (user_id, category_id, year, month, limit_amount) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, category_id, year, month) DO UPDATE SET limit_amount = EXCLUDED.limit_amount
         RETURNING *`,
        [userId, b.category_id, b.year, b.month, b.limit_amount],
      )
      return toBudget(rows[0])
    },
    async deleteBudget(userId: string, id: string): Promise<boolean> {
      const { rows } = await db.query(`DELETE FROM budgets WHERE id = $1 AND user_id = $2 RETURNING id`, [id, userId])
      return rows.length > 0
    },
    /** Copia los presupuestos de un mes a otro sin sobrescribir los ya definidos. Devuelve cuántos se copiaron. */
    async copyBudgets(userId: string, from: { year: number; month: number }, to: { year: number; month: number }): Promise<number> {
      const { rows } = await db.query(
        `INSERT INTO budgets (user_id, category_id, year, month, limit_amount)
         SELECT user_id, category_id, $4, $5, limit_amount FROM budgets
         WHERE user_id = $1 AND year = $2 AND month = $3
         ON CONFLICT (user_id, category_id, year, month) DO NOTHING RETURNING id`,
        [userId, from.year, from.month, to.year, to.month],
      )
      return rows.length
    },

    // ---------- Importación masiva ----------
    /** Inserta gastos en bloque. Los que tengan un import_ref ya existente se omiten. Devuelve cuántos se insertaron. */
    async bulkInsertExpenses(userId: string, createdBy: string, rows: { category_id: string; amount: number; date: string; description: string; payment_method: PaymentMethod; import_ref: string | null }[]): Promise<number> {
      if (!rows.length) return 0
      const { rows: out } = await db.query(
        `INSERT INTO expenses (user_id, created_by, category_id, amount, date, description, payment_method, import_ref)
         SELECT $1, $2, t.category_id, t.amount, t.date, t.description, t.payment_method, t.import_ref
         FROM unnest($3::uuid[], $4::numeric[], $5::date[], $6::text[], $7::text[], $8::text[])
           AS t(category_id, amount, date, description, payment_method, import_ref)
         ON CONFLICT (user_id, import_ref) WHERE import_ref IS NOT NULL DO NOTHING
         RETURNING id`,
        [userId, createdBy, rows.map((r) => r.category_id), rows.map((r) => r.amount), rows.map((r) => r.date),
          rows.map((r) => r.description), rows.map((r) => r.payment_method), rows.map((r) => r.import_ref)],
      )
      return out.length
    },
    async bulkInsertIncomes(userId: string, createdBy: string, rows: { amount: number; date: string; description: string; import_ref: string | null }[]): Promise<number> {
      if (!rows.length) return 0
      const { rows: out } = await db.query(
        `INSERT INTO incomes (user_id, created_by, amount, date, description, import_ref)
         SELECT $1, $2, t.amount, t.date, t.description, t.import_ref
         FROM unnest($3::numeric[], $4::date[], $5::text[], $6::text[]) AS t(amount, date, description, import_ref)
         ON CONFLICT (user_id, import_ref) WHERE import_ref IS NOT NULL DO NOTHING
         RETURNING id`,
        [userId, createdBy, rows.map((r) => r.amount), rows.map((r) => r.date), rows.map((r) => r.description), rows.map((r) => r.import_ref)],
      )
      return out.length
    },
    async bulkUpsertBudgets(userId: string, rows: Omit<Budget, 'id'>[]): Promise<number> {
      if (!rows.length) return 0
      const { rows: out } = await db.query(
        `INSERT INTO budgets (user_id, category_id, year, month, limit_amount)
         SELECT $1, t.category_id, t.year, t.month, t.limit_amount
         FROM unnest($2::uuid[], $3::int[], $4::int[], $5::numeric[]) AS t(category_id, year, month, limit_amount)
         ON CONFLICT (user_id, category_id, year, month) DO UPDATE SET limit_amount = EXCLUDED.limit_amount
         RETURNING id`,
        [userId, rows.map((r) => r.category_id), rows.map((r) => r.year), rows.map((r) => r.month), rows.map((r) => r.limit_amount)],
      )
      return out.length
    },
    async categoryIds(userId: string): Promise<Set<string>> {
      const { rows } = await db.query(`SELECT id FROM categories WHERE user_id = $1`, [userId])
      return new Set(rows.map((r) => r.id as string))
    },

    /**
     * Empieza de cero: borra gastos, ingresos y presupuestos del usuario. Si resetCategories,
     * también borra sus categorías y vuelve a crear las de por defecto. El perfil y lo compartido se conservan.
     */
    async resetData(userId: string, resetCategories: boolean): Promise<{ expenses: number; incomes: number; budgets: number }> {
      const e = await db.query(`DELETE FROM expenses WHERE user_id = $1 RETURNING id`, [userId])
      const i = await db.query(`DELETE FROM incomes WHERE user_id = $1 RETURNING id`, [userId])
      const b = await db.query(`DELETE FROM budgets WHERE user_id = $1 RETURNING id`, [userId])
      if (resetCategories) {
        await db.query(`DELETE FROM categories WHERE user_id = $1`, [userId])
        await insertDefaultCategories(userId)
      }
      return { expenses: e.rows.length, incomes: i.rows.length, budgets: b.rows.length }
    },

    // ---------- Compartir ----------
    async listShares(userId: string): Promise<SharesInfo> {
      const [members, shared] = await Promise.all([
        db.query(`SELECT u.id, u.name, u.email, u.currency, s.created_at AS since FROM shares s JOIN users u ON u.id = s.member_id
                  WHERE s.owner_id = $1 ORDER BY s.created_at`, [userId]),
        db.query(`SELECT u.id, u.name, u.email, u.currency, s.created_at AS since FROM shares s JOIN users u ON u.id = s.owner_id
                  WHERE s.member_id = $1 ORDER BY s.created_at`, [userId]),
      ])
      return { members: members.rows.map(toPerson), sharedWithMe: shared.rows.map(toPerson) }
    },
    /** Da acceso a `memberId` a las finanzas de `ownerId`. Devuelve false si ya existía. */
    async addShare(ownerId: string, memberId: string): Promise<boolean> {
      const { rows } = await db.query(
        `INSERT INTO shares (owner_id, member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING owner_id`,
        [ownerId, memberId],
      )
      return rows.length > 0
    },
    async removeShare(ownerId: string, memberId: string): Promise<boolean> {
      const { rows } = await db.query(`DELETE FROM shares WHERE owner_id = $1 AND member_id = $2 RETURNING owner_id`, [ownerId, memberId])
      return rows.length > 0
    },
    async hasAccess(memberId: string, ownerId: string): Promise<boolean> {
      if (memberId === ownerId) return true
      const { rows } = await db.query(`SELECT 1 FROM shares WHERE owner_id = $1 AND member_id = $2`, [ownerId, memberId])
      return rows.length > 0
    },
  }
}

export type Repo = ReturnType<typeof createRepo>
