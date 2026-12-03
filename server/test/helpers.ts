import 'reflect-metadata'
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { expect } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { configureApp } from '../src/app.factory.js'
import { loadConfig } from '../src/config.js'
import { AI_DEEP, CONFIG, DATABASE, FILE_STORAGE, LOGIN_LIMITER, MAILER } from '../src/di.js'
import type { DeepChecker } from '../src/ai/ai.js'
import { createMemoryStorage } from '../src/submissions/storage.js'
import { createMemoryMailer } from '../src/mail/mailer.js'
import { ANONYMOUS, createPgliteDatabase, type Database, type Role } from '../src/db/database.js'
import { migrate } from '../src/db/migrate.js'
import { createMemoryLimiter, type LoginLimiter } from '../src/auth/login-limiter.js'
import { hashPassword } from '../src/auth/tokens.js'

export const PASS = 'TestPass-2026'
export const ORIGIN = 'http://localhost:3000'
export const config = loadConfig({ JWT_SECRET: 'test-secret-0123456789-abcdefghijklmnop', BCRYPT_COST: '4', ALLOWED_ORIGINS: ORIGIN })

/** Claude-ийн оронд тестийн хуурамч гүнзгий шалгагч (тест бүр impl-ийг солино). */
export const aiDeep: { impl: DeepChecker; calls: number } = {
  calls: 0,
  impl: async () => {
    throw new Error('aiDeep.impl тохируулаагүй')
  },
}

export interface Ctx {
  app: INestApplication
  db: Database
  mailer: ReturnType<typeof createMemoryMailer>
  storage: ReturnType<typeof createMemoryStorage>
  http: () => ReturnType<typeof request>
  ids: Record<string, number>
  addUser(key: string, role: Role, code?: string | null): Promise<number>
  login(key: string, password?: string): Promise<request.Response>
  /** Нэвтэрч session cookie буцаана. */
  cookieOf(key: string, password?: string): Promise<string>
}

/** Санах ойн PGlite дээр бодит schema-тай бүрэн Nest app. */
export async function createCtx(limiter: LoginLimiter = createMemoryLimiter()): Promise<Ctx> {
  const db = await createPgliteDatabase()
  await migrate(db)
  const mailer = createMemoryMailer()
  const storage = createMemoryStorage()
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(DATABASE)
    .useValue(db)
    .overrideProvider(LOGIN_LIMITER)
    .useValue(limiter)
    .overrideProvider(MAILER)
    .useValue(mailer)
    .overrideProvider(FILE_STORAGE)
    .useValue(storage)
    .overrideProvider(AI_DEEP)
    .useValue(((i) => (aiDeep.calls++, aiDeep.impl(i))) satisfies DeepChecker)
    .compile()
  const app = configureApp(moduleRef.createNestApplication())
  await app.init()
  const ids: Record<string, number> = {}
  const http = () => request(app.getHttpServer())
  const ctx: Ctx = {
    app,
    db,
    mailer,
    storage,
    http,
    ids,
    async addUser(key, role, code = null) {
      const hash = await hashPassword(PASS, 4)
      const { rows } = await db.tx(ANONYMOUS, (q) =>
        q.query<{ id: number }>(`insert into users (email, password_hash, full_name, role, student_code) values ($1,$2,$3,$4,$5) returning id`, [
          `${key}@test.mn`,
          hash,
          `Тест ${key}`,
          role,
          code,
        ]),
      )
      ids[key] = rows[0].id
      return rows[0].id
    },
    login: (key, password = PASS) => http().post('/api/auth/login').send({ email: `${key}@test.mn`, password }),
    async cookieOf(key, password = PASS) {
      const res = await ctx.login(key, password)
      expect(res.status, JSON.stringify(res.body)).toBe(200)
      const raw = res.headers['set-cookie'] as unknown as string[]
      return raw.map((c) => c.split(';')[0]).join('; ')
    },
  }
  return ctx
}
