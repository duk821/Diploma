// Redis limiter: Upstash-ийн оронд TTL-тэй хуурамч Redis (хугацааг гараар урагшлуулна).
import { expect, test } from 'vitest'
import { createRedisLimiter, type MinimalRedis } from '../src/auth/login-limiter.js'

function fakeRedis() {
  let now = 0
  const store = new Map<string, { v: number; exp: number | null }>()
  const live = (k: string) => {
    const e = store.get(k)
    if (e && e.exp !== null && e.exp <= now) store.delete(k)
    return store.get(k)
  }
  const redis: MinimalRedis = {
    async incr(k) {
      const e = live(k) ?? { v: 0, exp: null }
      e.v += 1
      store.set(k, e)
      return e.v
    },
    async expire(k, s) {
      const e = live(k)
      if (e) e.exp = now + s * 1000
      return 1
    },
    async get<T>(k: string) {
      return (live(k)?.v ?? null) as T | null
    },
    async ttl(k) {
      const e = live(k)
      return !e ? -2 : e.exp === null ? -1 : Math.ceil((e.exp - now) / 1000)
    },
    async del(k) {
      store.delete(k)
      return 1
    },
  }
  return { redis, advance: (ms: number) => (now += ms) }
}

test('4 буруу оролдлогод түгжихгүй, 5 дахьд 15 минут түгжинэ, дараа нь тайлагдана', async () => {
  const { redis, advance } = fakeRedis()
  const l = createRedisLimiter(redis)
  for (let i = 0; i < 4; i++) await l.fail('a@x.mn')
  expect(await l.isLocked('a@x.mn')).toBe(0)
  advance(60_000)
  await l.fail('a@x.mn')
  expect(await l.isLocked('a@x.mn')).toBe(900)
  advance(899_000)
  expect(await l.isLocked('a@x.mn')).toBe(1)
  advance(1_000)
  expect(await l.isLocked('a@x.mn')).toBe(0)
})

test('амжилттай нэвтрэлт тоолуурыг цэвэрлэнэ; хэрэглэгч бүр тусдаа', async () => {
  const { redis } = fakeRedis()
  const l = createRedisLimiter(redis)
  for (let i = 0; i < 4; i++) await l.fail('a@x.mn')
  await l.reset('a@x.mn')
  await l.fail('a@x.mn')
  expect(await l.isLocked('a@x.mn')).toBe(0)
  for (let i = 0; i < 5; i++) await l.fail('b@x.mn')
  expect(await l.isLocked('b@x.mn')).toBeGreaterThan(0)
  expect(await l.isLocked('a@x.mn')).toBe(0)
})

test('15 минутын цонх өнгөрвөл хуучин буруу оролдлого тоологдохгүй', async () => {
  const { redis, advance } = fakeRedis()
  const l = createRedisLimiter(redis)
  for (let i = 0; i < 4; i++) await l.fail('a@x.mn')
  advance(900_000)
  await l.fail('a@x.mn')
  expect(await l.isLocked('a@x.mn')).toBe(0)
})
