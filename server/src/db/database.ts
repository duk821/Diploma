// Өгөгдлийн сангийн adapter: бодит PostgreSQL (pg) эсвэл локал PGlite.
// Транзакц бүрт API хэрэглэгчийг app.user_id / app.role тохиргоогоор дамжуулна
// (db/schema.sql-ийн trigger, аудит үүнийг ашиглана).
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { mkdirSync } from 'node:fs'

export type Role = 'student' | 'advisor' | 'head' | 'reviewer' | 'secretary' | 'admin' | 'external' | 'dept_assistant'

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
  /** Транзакц, context шаардлагагүй ганц унших query (нэг round trip). */
  read<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>
  /** Олон statement-тэй SQL (migration). */
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

export const ANONYMOUS: RequestContext = { userId: null, role: null }

function contextSql(ctx: RequestContext) {
  const id = ctx.userId === null ? '' : String(ctx.userId)
  const role = ctx.role ?? ''
  if (!/^\d*$/.test(id) || !/^[a-z_]*$/.test(role)) throw new Error('Буруу хүсэлтийн context')
  return `select set_config('app.user_id', '${id}', true), set_config('app.role', '${role}', true)`
}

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
  // DB алсад (~90ms/round trip): холболтыг удаан хадгалж, дахин холбогдох (~400ms) зардлаас зайлсхийнэ
  // Vercel (serverless): instance бүр цөөн холболт — Supabase pooler-ийн хязгаарт багтаана
  const pool = new pg.Pool({ connectionString, idleTimeoutMillis: process.env.VERCEL ? 10_000 : 300_000, keepAlive: true, max: process.env.VERCEL ? 3 : 10 })
  // Supabase pooler сул холболтыг тасалдаг (ECONNRESET): handler-гүй бол процесс унана. Pool тэр холболтыг хаяж дараа нь шинээр нээнэ.
  pool.on('error', (err) => console.warn(`DB idle холболт тасарлаа: ${err.message}`))
  return {
    async tx(ctx, fn) {
      const client = await pool.connect()
      // Ашиглагдаж буй холболт тасарвал (ECONNRESET) процесс унахгүй: хүсэлт алдаа буцааж, эвдэрсэн client-ийг pool-оос хаяна
      let broken: Error | undefined
      const onError = (e: Error) => (broken = e)
      client.on('error', onError)
      try {
        // begin + context нэг round trip-ээр (simple query протокол параметр авдаггүй тул утгыг шалгаж оруулна)
        await client.query(`begin; ${contextSql(ctx)}`)
        const result = await fn(client as unknown as Queryable)
        await client.query('commit')
        return result
      } catch (err) {
        await client.query('rollback').catch(() => {})
        throw err
      } finally {
        client.off('error', onError)
        client.release(broken)
      }
    },
    async read<T>(sql: string, params?: unknown[]) {
      const r = await pool.query(sql, params)
      return { rows: r.rows as T[] }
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
    // PGlite нэг холболттой: транзакцын түгжээгээр дамжуулж нээлттэй транзакц руу орохоос сэргийлнэ
    read<T>(sql: string, params?: unknown[]) {
      return db.transaction(async (t) => ({ rows: (await t.query<T>(sql, params)).rows }))
    },
    async exec(sql) {
      await db.exec(sql)
    },
    close: () => db.close(),
  }
}
