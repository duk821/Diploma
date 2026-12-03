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
