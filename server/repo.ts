// Capa de acceso a datos (PostgreSQL). Todas las consultas filtran por user_id para aislar a cada usuario.
import type { Budget, Category, Expense, Income, PaymentMethod, User } from '../shared/types'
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
  monthly_savings_goal: num(r.monthly_savings_goal), created_at: isoTs(r.created_at),
})
const toCategory = (r: any): Category => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, type: r.type })
const toExpense = (r: any): Expense => ({
  id: r.id, category_id: r.category_id, amount: num(r.amount), date: isoDate(r.date),
  description: r.description, payment_method: r.payment_method, created_at: isoTs(r.created_at),
})
const toIncome = (r: any): Income => ({
  id: r.id, amount: num(r.amount), date: isoDate(r.date), description: r.description, created_at: isoTs(r.created_at),
})
const toBudget = (r: any): Budget => ({
  id: r.id, category_id: r.category_id, year: Number(r.year), month: Number(r.month), limit_amount: num(r.limit_amount),
})

export function createRepo(db: Queryable) {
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
      // Categorías por defecto
      const values: unknown[] = []
      const tuples = DEFAULT_CATEGORIES.map((c, i) => {
        values.push(user.id, c.name, c.icon, c.color, c.type, i)
        const b = i * 6
        // created_at escalonado para conservar el orden por defecto (más usadas primero)
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, NOW() + make_interval(secs => $${b + 6}::int))`
      })
      await db.query(`INSERT INTO categories (user_id, name, icon, color, type, created_at) VALUES ${tuples.join(', ')}`, values)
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
    async updateUser(id: string, p: Partial<Pick<User, 'name' | 'currency' | 'monthly_savings_goal'>>): Promise<User | null> {
      const { rows } = await db.query(
        `UPDATE users SET name = COALESCE($2, name), currency = COALESCE($3, currency),
           monthly_savings_goal = COALESCE($4, monthly_savings_goal) WHERE id = $1 RETURNING *`,
        [id, p.name ?? null, p.currency ?? null, p.monthly_savings_goal ?? null],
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
        `SELECT * FROM expenses WHERE user_id = $1
           AND ($2::date IS NULL OR date >= $2::date)
           AND ($3::date IS NULL OR date <= $3::date)
           AND ($4::uuid IS NULL OR category_id = $4::uuid)
           AND ($5::text IS NULL OR description ILIKE '%' || $5::text || '%')
         ORDER BY date DESC, created_at DESC LIMIT 1000`,
        [userId, f.from ?? null, f.to ?? null, f.categoryId ?? null, f.q ?? null],
      )
      return rows.map(toExpense)
    },
    async createExpense(userId: string, e: { category_id: string; amount: number; date: string; description: string; payment_method: PaymentMethod }): Promise<Expense> {
      const { rows } = await db.query(
        `INSERT INTO expenses (user_id, category_id, amount, date, description, payment_method)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [userId, e.category_id, e.amount, e.date, e.description, e.payment_method],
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
        `SELECT * FROM incomes WHERE user_id = $1 AND ($2::date IS NULL OR date >= $2::date)
           AND ($3::date IS NULL OR date <= $3::date) ORDER BY date DESC, created_at DESC`,
        [userId, f.from ?? null, f.to ?? null],
      )
      return rows.map(toIncome)
    },
    async createIncome(userId: string, i: { amount: number; date: string; description: string }): Promise<Income> {
      const { rows } = await db.query(
        `INSERT INTO incomes (user_id, amount, date, description) VALUES ($1, $2, $3, $4) RETURNING *`,
        [userId, i.amount, i.date, i.description],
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
  }
}

export type Repo = ReturnType<typeof createRepo>
