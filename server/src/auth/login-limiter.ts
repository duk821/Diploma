// UC1 өөр урсгал 2a: 5 удаа буруу оролдвол 15 минут түгжинэ.
// Production-д Upstash Redis (serverless instance-ууд нэг төлөв хуваалцана), локал/тестэд санах ой.
import { Redis } from '@upstash/redis'

export interface LoginLimiter {
  /** Үлдсэн секунд, 0 = түгжээгүй */
  isLocked(key: string): Promise<number>
  fail(key: string): Promise<void>
  reset(key: string): Promise<void>
}

export const MAX_ATTEMPTS = 5
export const LOCK_SEC = 15 * 60

export function createMemoryLimiter(max = MAX_ATTEMPTS, lockSec = LOCK_SEC, now = () => Date.now()): LoginLimiter {
  const state = new Map<string, { count: number; until: number }>()
  return {
    async isLocked(key) {
      const s = state.get(key)
      if (!s || s.count < max || s.until <= now()) return 0
      return Math.ceil((s.until - now()) / 1000)
    },
    async fail(key) {
      let s = state.get(key)
      if (!s || s.until <= now()) s = { count: 0, until: now() + lockSec * 1000 }
      s.count += 1
      if (s.count >= max) s.until = now() + lockSec * 1000
      state.set(key, s)
    },
    async reset(key) {
      state.delete(key)
    },
  }
}

/** Upstash-ийн бидэнд хэрэгтэй хэсэг (тестэд хуурамч объектоор орлуулна). */
export interface MinimalRedis {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
  get<T>(key: string): Promise<T | null>
  ttl(key: string): Promise<number>
  del(key: string): Promise<unknown>
}

/** Түлхүүр 15 минутын цонхонд буруу оролдлогыг тоолно; 5 дахь оролдлогоос 15 минут түгжинэ. */
export function createRedisLimiter(redis: MinimalRedis, max = MAX_ATTEMPTS, lockSec = LOCK_SEC): LoginLimiter {
  const k = (key: string) => `login-fail:${key}`
  return {
    async isLocked(key) {
      const count = Number((await redis.get<number>(k(key))) ?? 0)
      if (count < max) return 0
      const ttl = await redis.ttl(k(key))
      return ttl > 0 ? ttl : 0
    },
    async fail(key) {
      const count = await redis.incr(k(key))
      if (count === 1 || count >= max) await redis.expire(k(key), lockSec)
    },
    async reset(key) {
      await redis.del(k(key))
    },
  }
}

export function createUpstashLimiter(url: string, token: string): LoginLimiter {
  return createRedisLimiter(new Redis({ url, token }))
}
