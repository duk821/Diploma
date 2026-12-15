import 'dotenv/config'

export interface Config {
  production: boolean
  port: number
  jwtSecret: string
  jwtExpiresIn: string
  /** Cookie-ийн нас (секунд) — JWT-ийн хугацаатай ижил байна. */
  sessionMaxAgeSec: number
  cookieName: string
  cookieSecure: boolean
  /** CSRF: өөрчлөх хүсэлтийн Origin толгой эдгээрийн нэг байх ёстой. */
  allowedOrigins: string[]
  databaseUrl: string | null
  pgliteDir: string
  bcryptCost: number
  upstashUrl: string | null
  upstashToken: string | null
  supabaseUrl: string | null
  supabaseServiceKey: string | null
  storageBucket: string
  /** Имэйл дэх холбоосын суурь (Next.js frontend). */
  appUrl: string
  /** Оюутны өөрийн бүртгэлд зөвшөөрөгдөх имэйл домэйн. */
  signupDomain: string
  resendApiKey: string | null
  emailFrom: string | null
  /** SMTP (Gmail/Outlook): user + pass байвал Resend-ээс түрүүлж хэрэглэнэ. */
  smtp: { host: string; port: number; user: string; pass: string } | null
  /** POST /jobs/* -ийг scheduler (Vercel Cron, QStash) дуудахад шаардах нууц. Байхгүй бол endpoint хаалттай. */
  cronSecret: string | null
  skipEmailVerification: boolean
  /** Шалгуулах/демо орчин (DEMO_MODE=1): Upstash, Resend, CRON заавал биш — нэвтрэх хязгаар санах ойд, имэйл консолд. */
  demoMode: boolean
  /** off | heuristic (зөвхөн хурдан, локал) | claude (гүнзгий шалгалт: материал Anthropic руу илгээгдэнэ). */
  aiEngine: 'off' | 'heuristic' | 'claude'
  aiModel: string
}

const DURATION = /^(\d+)([smhd])$/
const UNIT_SEC = { s: 1, m: 60, h: 3600, d: 86400 } as const

function durationToSec(v: string): number {
  const m = DURATION.exec(v)
  if (!m) throw new Error(`JWT_EXPIRES_IN буруу байна: "${v}" (жишээ: 8h, 30m).`)
  return Number(m[1]) * UNIT_SEC[m[2] as keyof typeof UNIT_SEC]
}

function parseAiEngine(v = 'heuristic'): Config['aiEngine'] {
  if (v === 'off' || v === 'heuristic' || v === 'claude') return v
  throw new Error(`AI_ENGINE буруу: "${v}" (off | heuristic | claude).`)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production'
  const jwtSecret = env.JWT_SECRET ?? ''
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET орчны хувьсагч 32-оос доошгүй тэмдэгттэй байх ёстой (.env файлыг шалгана уу).')
  }
  const jwtExpiresIn = env.JWT_EXPIRES_IN ?? '8h'
  const config: Config = {
    production,
    port: Number(env.PORT ?? 4000),
    jwtSecret,
    jwtExpiresIn,
    sessionMaxAgeSec: durationToSec(jwtExpiresIn),
    cookieName: 'dtpms_session',
    cookieSecure: production,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean),
    databaseUrl: env.DATABASE_URL || null,
    pgliteDir: env.PGLITE_DIR ?? '.data/pglite',
    bcryptCost: Number(env.BCRYPT_COST ?? 10),
    upstashUrl: env.UPSTASH_REDIS_REST_URL || null,
    upstashToken: env.UPSTASH_REDIS_REST_TOKEN || null,
    supabaseUrl: env.SUPABASE_URL || null,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY || null,
    storageBucket: env.STORAGE_BUCKET ?? 'submissions',
    appUrl: (env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
    signupDomain: (env.SIGNUP_EMAIL_DOMAIN ?? 'ufe.edu.mn').toLowerCase(),
    resendApiKey: env.RESEND_API_KEY || null,
    emailFrom: env.EMAIL_FROM || null,
    smtp: env.SMTP_USER && env.SMTP_PASS
      ? { host: env.SMTP_HOST || 'smtp.gmail.com', port: Number(env.SMTP_PORT || 465), user: env.SMTP_USER, pass: env.SMTP_PASS }
      : null,
    cronSecret: env.CRON_SECRET || null,
    // shortcut: имэйл илгээх тохиргоо (Resend) бэлэн болтол түр; бэлэн болмогц .env-ээс устгана
    skipEmailVerification: env.SKIP_EMAIL_VERIFICATION === '1',
    demoMode: env.DEMO_MODE === '1',
    aiEngine: parseAiEngine(env.AI_ENGINE),
    aiModel: env.AI_MODEL || 'claude-opus-5-5',
  }
  // Production-д санах ойн fallback ашиглахгүй: serverless instance бүр тусдаа санах ойтой.
  if (production && config.skipEmailVerification) throw new Error('SKIP_EMAIL_VERIFICATION-ийг production орчинд асааж болохгүй.')
  if (production) {
    const required: [string, unknown][] = [
      ['DATABASE_URL', config.databaseUrl],
      ['SUPABASE_URL', config.supabaseUrl],
      ['SUPABASE_SERVICE_ROLE_KEY', config.supabaseServiceKey],
      ['APP_URL', env.APP_URL],
    ]
    const full: [string, unknown][] = [
      ['UPSTASH_REDIS_REST_URL', config.upstashUrl],
      ['UPSTASH_REDIS_REST_TOKEN', config.upstashToken],
      ['SMTP_USER/SMTP_PASS эсвэл RESEND_API_KEY+EMAIL_FROM', config.smtp || (config.resendApiKey && config.emailFrom)],
      ['CRON_SECRET', config.cronSecret],
    ]
    // Демо горимд эдгээр нь заавал биш, гэхдээ дутууг логт сануулна
    if (config.demoMode) {
      const soft = full.filter(([, v]) => !v).map(([k]) => k)
      if (soft.length) console.warn(`[config] DEMO_MODE: ${soft.join(', ')} тохируулаагүй — нэвтрэх хязгаар санах ойд, имэйл илгээхгүй (консолд), jobs хаалттай.`)
    }
    const missing = (config.demoMode ? required : [...required, ...full]).filter(([, v]) => !v).map(([k]) => k)
    if (missing.length) throw new Error(`Production орчинд дараах хувьсагч заавал: ${missing.join(', ')}`)
  }
  return config
}
