import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Config } from '../config.js'
import { ANONYMOUS, createPgDatabase, createPgliteDatabase, type Database } from './database.js'

export const SCHEMA_PATH = fileURLToPath(new URL('../../db/schema.sql', import.meta.url))
const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url))

/** DATABASE_URL байвал PostgreSQL, үгүй бол локал PGlite (суулгалтгүй хөгжүүлэлтэд). */
export async function connect(config: Config): Promise<Database> {
  if (config.databaseUrl) return createPgDatabase(config.databaseUrl)
  return createPgliteDatabase(config.pgliteDir)
}

/** Хувилбар 1 = db/schema.sql; дараа нь db/migrations/NNN_нэр.sql-ийг дугаарын дарааллаар нэг удаа. */
export async function migrate(db: Database): Promise<'applied' | 'up-to-date'> {
  await db.exec(`create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())`)
  const done = await db.tx(ANONYMOUS, (q) => q.query<{ version: number }>(`select version from schema_migrations`))
  const applied = new Set(done.rows.map((r) => Number(r.version)))
  const steps = [
    { version: 1, path: SCHEMA_PATH },
    ...readdirSync(MIGRATIONS_DIR)
      .filter((f) => /^\d+_.*\.sql$/.test(f))
      .map((f) => ({ version: parseInt(f, 10), path: MIGRATIONS_DIR + f }))
      .sort((a, b) => a.version - b.version),
  ]
  let ran = false
  for (const s of steps) {
    if (applied.has(s.version)) continue
    await db.exec(`begin;\n${readFileSync(s.path, 'utf8')}\ninsert into schema_migrations (version) values (${s.version});\ncommit;`)
    ran = true
  }
  return ran ? 'applied' : 'up-to-date'
}
