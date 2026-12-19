// Оюутан, багшийн өөрийн бүртгэл: зөвхөн байгууллагын домэйн.
import { HttpError } from '../common/errors.js'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { Config } from '../config.js'
import type { Queryable } from '../db/database.js'
import type { Mailer } from '../mail/mailer.js'
import { password } from '../users/schemas.js'

export const VERIFY_TTL_HOURS = 24
export const RESEND_COOLDOWN_SEC = 60

export const signupSchema = (domain: string) =>
  z.object({
    role: z.enum(['student', 'advisor'], { error: 'Оюутан эсвэл багш гэдгээ сонгоно уу.' }).default('student'),
    email: z
      .string({ error: 'Имэйл хаягаа оруулна уу.' })
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: 'Имэйл хаяг буруу байна.' }))
      .refine((v) => v.endsWith(`@${domain}`), { error: `Зөвхөн @${domain} хаягаар бүртгүүлнэ.` }),
    full_name: z.string({ error: 'Овог, нэрээ оруулна уу.' }).trim().min(2, { error: 'Овог, нэрээ бүтэн бичнэ үү.' }).max(120),
    password,
  })
    // Сургуулийн имэйлийн @-ийн өмнөх хэсэг нь оюутны код (b21fa0001@ufe.edu.mn → B21FA0001)
    .refine((v) => v.role !== 'student' || /^[a-z0-9]{6,12}$/.test(v.email.split('@')[0]), { path: ['email'], error: 'Оюутны кодтой сургуулийн имэйлээ оруулна уу (жишээ: b21fa0001@ufe.edu.mn).' })
    .transform((v) => ({ ...v, student_code: v.role === 'student' ? v.email.split('@')[0].toUpperCase() : null }))

export const tokenSchema = z.object({ token: z.string({ error: 'Холбоос буруу байна.' }).min(20, { error: 'Холбоос буруу байна.' }).max(200) })
export const emailOnlySchema = z.object({ email: z.string().trim().toLowerCase().max(200) })

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** Шинэ токен үүсгэж (хуучныг солино) баталгаажуулах имэйл илгээнэ. */
export async function issueVerification(q: Queryable, mailer: Mailer, config: Config, user: { id: number; email: string; full_name: string }) {
  const token = randomBytes(32).toString('base64url')
  await q.query(
    `insert into email_verifications (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(hours => $3))
     on conflict (user_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = now()`,
    [user.id, hashToken(token), VERIFY_TTL_HOURS],
  )
  const link = `${config.appUrl}/verify-email?token=${token}`
  try {
    await mailer.send({
      to: user.email,
      subject: 'ДТЯУС — имэйл хаягаа баталгаажуулна уу',
      text: `Сайн байна уу, ${user.full_name}.\n\nБүртгэлээ идэвхжүүлэхийн тулд ${VERIFY_TTL_HOURS} цагийн дотор дараах холбоосоор орно уу:\n${link}\n\nХэрэв та бүртгүүлээгүй бол энэ имэйлийг үл тооно уу.`,
    })
  } catch (e) {
    // Шуудангийн сервер (SMTP нэвтрэлт гэх мэт) алдаа: transaction буцаж хэрэглэгч үүсэхгүй; ерөнхий 500 биш ойлгомжтой 503
    console.error('verification mail failed', e)
    throw new HttpError(503, 'mail_failed', 'Баталгаажуулах имэйл илгээж чадсангүй. Түр хүлээгээд дахин оролдоно уу, эсвэл тэнхимд хандана уу.')
  }
}
