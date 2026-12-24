// UC1 — нэвтрэх, гарах, өөрийн мэдээлэл, нууц үг солих (FR-01)
import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { Response } from 'express'
import { CONFIG, DATABASE, LOGIN_LIMITER, MAILER } from '../di.js'
import type { Config } from '../config.js'
import { ANONYMOUS, type Database, type Role } from '../db/database.js'
import { HttpError, badRequest } from '../common/errors.js'
import { changePasswordSchema, loginSchema, password, USER_COLUMNS } from '../users/schemas.js'
import { imageMime } from '../imports/parse.js'
import { asUser, CurrentUser, EFFECTIVE_ROLE, Public, type AuthUser } from './auth.guard.js'
import type { LoginLimiter } from './login-limiter.js'
import { checkPassword, DUMMY_HASH, hashPassword, signToken } from './tokens.js'
import type { Mailer } from '../mail/mailer.js'
import { optionalText } from '../common/validation.js'
import { managerIds, notify } from '../notify/notify.js'
import { emailOnlySchema, hashToken, issueVerification, RESEND_COOLDOWN_SEC, signupSchema, tokenSchema } from './signup.js'

const profileSchema = z
  .object({
    last_name: z.string().trim().min(1, { error: 'Овгоо оруулна уу.' }).max(60),
    first_name: z.string().trim().min(1, { error: 'Нэрээ оруулна уу.' }).max(60),
    phone: optionalText(30),
    position: optionalText(120),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })

const resetSchema = z.object({ token: tokenSchema.shape.token, password })
const RESET_TTL_MIN = 30
const PHOTO_MAX_BYTES = 3 * 1024 * 1024
// photo_version: зураг солиход URL өөрчлөгдөж браузерын кэш шинэчлэгдэнэ
const ME_COLUMNS = `${USER_COLUMNS.replace(' role,', ` ${EFFECTIVE_ROLE} as role,`)}, exists (select 1 from user_photos p where p.user_id = users.id) as has_photo,
  (select floor(extract(epoch from p.updated_at) * 1000)::bigint::text from user_photos p where p.user_id = users.id) as photo_version,
  (users.role = 'student' and exists (select 1 from academic_years y where y.is_active
     and not exists (select 1 from self_assessments s where s.student_id = users.id and s.academic_year_id = y.id))) as needs_self_assessment`

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(LOGIN_LIMITER) private readonly limiter: LoginLimiter,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { email, password } = loginSchema.parse(body)
    const lockedFor = await this.limiter.isLocked(email)
    if (lockedFor > 0) {
      throw new HttpError(429, 'locked', `Олон удаа буруу оролдсон тул ${Math.ceil(lockedFor / 60)} минутын дараа дахин оролдоно уу.`)
    }
    const { rows } = await this.db.tx(ANONYMOUS, (q) =>
      q.query<{ id: number; role: Role; is_active: boolean; password_hash: string }>(
        `select id, role, is_active, password_hash from users where lower(email) = $1`,
        [email],
      ),
    )
    const u = rows[0]
    // Хэрэглэгч олдоогүй ч bcrypt ажиллуулна — хариу хугацаагаар имэйл таахаас сэргийлнэ.
    const valid = await checkPassword(password, u?.password_hash ?? DUMMY_HASH)
    if (!u || !valid) {
      await this.limiter.fail(email)
      throw new HttpError(401, 'invalid_credentials', 'Имэйл эсвэл нууц үг буруу байна.')
    }
    if (!u.is_active) throw new HttpError(403, 'inactive', 'Таны бүртгэл идэвхгүй байна. Тэнхимийн нарийн бичигт хандана уу.')
    await this.limiter.reset(email)
    return this.startSession(res, u.id, u.role)
  }

  private async startSession(res: Response, id: number, role: Role) {
    const user = await this.db.tx(ANONYMOUS, (q) => q.query(`select ${ME_COLUMNS} from users where id = $1`, [id]))
    res.cookie(this.config.cookieName, signToken(this.config.jwtSecret, this.config.jwtExpiresIn, id, role), {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: this.config.sessionMaxAgeSec * 1000,
    })
    return { user: user.rows[0] }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(this.config.cookieName, { httpOnly: true, secure: this.config.cookieSecure, sameSite: 'lax', path: '/' })
  }

  @Public()
  @Post('signup')
  async signup(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const v = signupSchema(this.config.signupDomain).parse(body)
    const hash = await hashPassword(v.password, this.config.bcryptCost)
    const id = await this.db.tx(ANONYMOUS, async (q) => {
      const { rows } = await q.query<{ id: number; email: string; full_name: string }>(
        `insert into users (email, password_hash, full_name, role, student_code, is_active, email_verified_at)
         values ($1, $2, $3, $4::user_role, $5, $4::user_role = 'student', now()) returning id, email, full_name`,
        [v.email, hash, v.full_name, v.role, v.student_code],
      )
      if (v.role === 'advisor') {
        await notify(q, await managerIds(q), { kind: 'registration', title: `Багшийн бүртгэл идэвхжүүлэх хүсэлт: ${v.full_name}`, body: v.email, link: '/users' })
      }
      return rows[0].id
    })
    // Багшийн эрх олон оюутны мэдээлэл нээдэг тул нарийн бичиг/эрхлэгч идэвхжүүлтэл нэвтрэхгүй (хэн ч «багш» гэж сонгож чадна)
    if (v.role === 'advisor') return { message: 'Бүртгэл хүлээн авлаа' }
    // Имэйл баталгаажуулалтгүй: бүртгүүлэнгүүт шууд нэвтэрнэ (→ /welcome) — тэнхимийн шийдвэр, 2026-12
    return this.startSession(res, id, 'student')
  }

  @Public()
  @Post('verify-email')
  @HttpCode(204)
  async verifyEmail(@Body() body: unknown) {
    const { token } = tokenSchema.parse(body)
    const ok = await this.db.tx(ANONYMOUS, async (q) => {
      const { rows } = await q.query<{ user_id: number }>(
        `delete from email_verifications where token_hash = $1 and expires_at > now() returning user_id`,
        [hashToken(token)],
      )
      if (!rows[0]) return false
      await q.query(`update users set email_verified_at = now() where id = $1`, [rows[0].user_id])
      return true
    })
    if (!ok) throw badRequest('Холбоос хүчингүй эсвэл хугацаа нь дууссан. Шинэ холбоос авна уу.')
  }

  /** Имэйл бүртгэлтэй эсэхийг задруулахгүйн тулд үргэлж 204 буцаана. */
  @Public()
  @Post('resend-verification')
  @HttpCode(204)
  async resendVerification(@Body() body: unknown) {
    const { email } = emailOnlySchema.parse(body)
    await this.db.tx(ANONYMOUS, async (q) => {
      const { rows } = await q.query<{ id: number; email: string; full_name: string; recent: boolean }>(
        `select u.id, u.email, u.full_name,
                coalesce(v.created_at > now() - make_interval(secs => $2), false) as recent
           from users u left join email_verifications v on v.user_id = u.id
          where lower(u.email) = $1 and u.email_verified_at is null`,
        [email, RESEND_COOLDOWN_SEC],
      )
      if (rows[0] && !rows[0].recent) await issueVerification(q, this.mailer, this.config, rows[0])
    })
  }

  @Patch('me')
  async updateProfile(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = profileSchema.parse(body)
    const sets: string[] = []
    const params: unknown[] = []
    for (const [key, value] of Object.entries(v)) {
      params.push(value)
      sets.push(`${key} = $${params.length}`)
    }
    params.push(user.id)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(`update users set ${sets.join(', ')} where id = $${params.length} returning ${ME_COLUMNS}`, params),
    )
    return { user: rows[0] }
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, (q) => q.query(`select ${ME_COLUMNS} from users where id = $1`, [user.id]))
    return { user: { ...rows[0], acting_secretary: !!user.acting_secretary } }
  }

  /** Зургийн төрлийг эхний байтаар шалгана (5.6). Хуучныг солино. */
  @Post('me/photo')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } }))
  async uploadPhoto(@CurrentUser() user: AuthUser, @UploadedFile() file: { buffer: Buffer } | undefined) {
    if (!file?.buffer?.length) throw badRequest('Зураг сонгоно уу.')
    const mime = imageMime(file.buffer)
    if (!mime) throw badRequest('Зөвхөн JPEG, PNG, WebP зураг.')
    await asUser(this.db, user, (q) =>
      q.query(
        `insert into user_photos (user_id, mime_type, data) values ($1, $2, $3)
         on conflict (user_id) do update set mime_type = excluded.mime_type, data = excluded.data, updated_at = now()`,
        [user.id, mime, file.buffer],
      ),
    )
    return this.me(user)
  }

  @Delete('me/photo')
  async deletePhoto(@CurrentUser() user: AuthUser) {
    await asUser(this.db, user, (q) => q.query(`delete from user_photos where user_id = $1`, [user.id]))
    return this.me(user)
  }

  /** Имэйл бүртгэлтэй эсэхийг ил гаргахгүй: үргэлж 204. 60 секундэд нэгээс олон холбоос илгээхгүй. */
  @Public()
  @Post('forgot')
  @HttpCode(204)
  async forgot(@Body() body: unknown) {
    const { email } = emailOnlySchema.parse(body)
    await this.db.tx(ANONYMOUS, async (q) => {
      const { rows } = await q.query<{ id: number; email: string; full_name: string; recent: boolean }>(
        `select u.id, u.email, u.full_name,
                exists (select 1 from password_resets r where r.user_id = u.id and r.created_at > now() - make_interval(secs => $2)) as recent
           from users u where lower(u.email) = $1 and u.is_active and u.email_verified_at is not null`,
        [email, RESEND_COOLDOWN_SEC],
      )
      const u = rows[0]
      if (!u || u.recent) return
      const token = randomBytes(32).toString('base64url')
      await q.query(`insert into password_resets (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(mins => $3))`, [hashToken(token), u.id, RESET_TTL_MIN])
      await this.mailer.send({
        to: u.email,
        subject: 'ДТЯУС — нууц үг сэргээх',
        text: `Сайн байна уу, ${u.full_name}.

Шинэ нууц үг тохируулахын тулд ${RESET_TTL_MIN} минутын дотор дараах холбоосоор орно уу:
${this.config.appUrl}/reset?token=${token}

Хэрэв та хүсээгүй бол энэ имэйлийг үл тооно уу. Нууц үг тань өөрчлөгдөхгүй.`,
      })
    })
  }

  @Public()
  @Post('reset')
  @HttpCode(204)
  async reset(@Body() body: unknown) {
    const v = resetSchema.parse(body)
    const hash = await hashPassword(v.password, this.config.bcryptCost)
    await this.db.tx(ANONYMOUS, async (q) => {
      const { rows } = await q.query<{ user_id: number; email: string }>(
        `update password_resets r set used_at = now() from users u
          where r.token_hash = $1 and r.used_at is null and r.expires_at > now() and u.id = r.user_id and u.is_active
          returning r.user_id, u.email`,
        [hashToken(v.token)],
      )
      if (!rows[0]) throw badRequest('Холбоос хүчингүй эсвэл хугацаа нь дууссан. Дахин хүсэлт илгээнэ үү.')
      await q.query(`update users set password_hash = $1 where id = $2`, [hash, rows[0].user_id])
      // Бусад хүчинтэй холбоосыг хүчингүй болгоно
      await q.query(`update password_resets set used_at = now() where user_id = $1 and used_at is null`, [rows[0].user_id])
      await this.limiter.reset(rows[0].email.toLowerCase())
    })
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { current_password, new_password } = changePasswordSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ password_hash: string }>(`select password_hash from users where id = $1`, [user.id])
      if (!(await checkPassword(current_password, rows[0].password_hash))) {
        throw badRequest('Оруулсан мэдээллээ шалгана уу.', { current_password: 'Одоогийн нууц үг буруу байна.' })
      }
      await q.query(`update users set password_hash = $1 where id = $2`, [await hashPassword(new_password, this.config.bcryptCost), user.id])
    })
  }
}
