import { describe, expect, test } from 'vitest'
import { loadConfig } from '../src/config.js'

const base = { JWT_SECRET: 'test-secret-0123456789-abcdefghijklmnop' }

describe('SKIP_EMAIL_VERIFICATION', () => {
  test('анхдагчаар унтраалттай, зөвхөн "1" үед асна', () => {
    expect(loadConfig(base).skipEmailVerification).toBe(false)
    expect(loadConfig({ ...base, SKIP_EMAIL_VERIFICATION: 'true' }).skipEmailVerification).toBe(false)
    expect(loadConfig({ ...base, SKIP_EMAIL_VERIFICATION: '1' }).skipEmailVerification).toBe(true)
  })

  test('production орчинд асаахыг хориглоно', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', SKIP_EMAIL_VERIFICATION: '1' })).toThrow('SKIP_EMAIL_VERIFICATION')
  })
})

describe('DEMO_MODE (Vercel дээр шалгуулах орчин)', () => {
  const prod = { ...base, NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', APP_URL: 'https://web.example' }
  test('production: Upstash, Resend, CRON-гүй бол асахгүй', () => {
    expect(() => loadConfig(prod)).toThrow(/UPSTASH_REDIS_REST_URL.*RESEND_API_KEY.*CRON_SECRET/)
  })
  test('DEMO_MODE=1: зөвхөн DB, Supabase, APP_URL заавал', () => {
    expect(loadConfig({ ...prod, DEMO_MODE: '1' }).demoMode).toBe(true)
    expect(() => loadConfig({ ...prod, DEMO_MODE: '1', DATABASE_URL: '' })).toThrow('DATABASE_URL')
  })
})
