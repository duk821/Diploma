// Өгөгдлийн сангийн adapter: бодит PostgreSQL (pg) эсвэл локал PGlite.
// Транзакц бүрт API хэрэглэгчийг app.user_id / app.role тохиргоогоор дамжуулна
// (db/schema.sql-ийн trigger, аудит үүнийг ашиглана).
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { mkdirSync } from 'node:fs'

export type Role = 'student' | 'advisor' | 'head' | 'reviewer' | 'secretary' | 'admin'

export interface QueryResult<T> {
  rows: T[]
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>
}

export interface RequestContext {
  userId: number | null
  role: Role | null
}

export interface Database {
  /** Нэг транзакц дотор ажиллуулна; алдаа гарвал rollback хийнэ. */
  tx<T>(ctx: RequestContext, fn: (q: Queryable) => Promise<T>): Promise<T>
  /** Олон statement-тэй SQL (migration). */
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

export const ANONYMOUS: RequestContext = { userId: null, role: null }

async function applyContext(q: Queryable, ctx: RequestContext) {
  await q.query(`select set_config('app.user_id', $1, true), set_config('app.role', $2, true)`, [
    ctx.userId === null ? '' : String(ctx.userId),
    ctx.role ?? '',
  ])
}

// numeric → number, bigint → number (id-ууд Number.MAX_SAFE_INTEGER-ээс бага)
const NUMERIC_OID = 1700
const INT8_OID = 20

export function createPgDatabase(connectionString: string): Database {
  pg.types.setTypeParser(NUMERIC_OID, (v) => (v === null ? null : parseFloat(v)))
  pg.types.setTypeParser(INT8_OID, (v) => (v === null ? null : Number(v)))
  const pool = new pg.Pool({ connectionString })
  return {
    async tx(ctx, fn) {
      const client = await pool.connect()
      try {
        await client.query('begin')
        await applyContext(client as unknown as Queryable, ctx)
        const result = await fn(client as unknown as Queryable)
        await client.query('commit')
        return result
      } catch (err) {
        await client.query('rollback').catch(() => {})
        throw err
      } finally {
        client.release()
      }
    },
    async exec(sql) {
      await pool.query(sql)
    },
    close: () => pool.end(),
  }
}

export async function createPgliteDatabase(dataDir?: string): Promise<Database> {
  // PGlite эцэг хавтсыг өөрөө үүсгэдэггүй (шинэ clone дээр .data/ байхгүй).
  if (dataDir) mkdirSync(dataDir, { recursive: true })
  const db = await PGlite.create(dataDir, {
    parsers: {
      [NUMERIC_OID]: (v: string) => parseFloat(v),
      [INT8_OID]: (v: string) => Number(v),
    },
  })
  return {
    tx(ctx, fn) {
      return db.transaction(async (t) => {
        const q = t as unknown as Queryable
        await applyContext(q, ctx)
        return fn(q)
      })
    },
    async exec(sql) {
      await db.exec(sql)
    },
    close: () => db.close(),
  }
}
