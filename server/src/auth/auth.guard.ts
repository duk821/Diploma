import { createParamDecorator, Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { CONFIG, DATABASE } from '../di.js'
import type { Config } from '../config.js'
import { type Database, type Queryable, type Role } from '../db/database.js'
import { forbidden, unauthorized } from '../common/errors.js'
import { verifyToken } from './tokens.js'

export interface AuthUser {
  id: number
  email: string
  full_name: string
  role: Role
  student_code: string | null
  /** Эрхлэгч идэвхтэй улиралд өөрийгөө нарийн бичгээр томилсон: нарийн бичгийн бүх эрхтэй. */
  acting_secretary?: boolean
}

type AuthedRequest = Request & { user?: AuthUser }

const PUBLIC = 'dtpms:public'
const ROLES = 'dtpms:roles'
/** Нэвтрэлтгүй хандах endpoint. */
export const Public = () => SetMetadata(PUBLIC, true)
/** Зөвхөн эдгээр эрхтэй хэрэглэгч (controller эсвэл method дээр). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles)
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().user!)

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Бүх endpoint-д глобал: (1) CSRF — өөрчлөх хүсэлтийн Origin зөвшөөрөгдсөн байх,
 * (2) cookie дахь JWT, (3) хэрэглэгч идэвхтэй, эрх нь токентой ижил (FR-03), (4) @Roles.
 * Endpoint-д guard «мартах» боломжгүй: анхдагч нь хаалттай, нээхдээ @Public() бичнэ.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>()
    const origin = req.headers.origin
    // Browser өөрчлөх хүсэлтэд Origin-ийг заавал илгээдэг; Origin-гүй хүсэлт нь cookie-г хулгайлж чадахгүй (browser биш).
    if (!SAFE_METHODS.has(req.method) && origin && !this.config.allowedOrigins.includes(origin)) {
      throw forbidden('Зөвшөөрөгдөөгүй эх сурвалжаас ирсэн хүсэлт.')
    }
    const targets = [ctx.getHandler(), ctx.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true

    const token: unknown = req.cookies?.[this.config.cookieName]
    const payload = typeof token === 'string' && token ? verifyToken(this.config.jwtSecret, token) : null
    if (!payload) throw unauthorized()
    const { rows } = await this.db.read<AuthUser & { is_active: boolean }>(`select id, email, full_name, ${EFFECTIVE_ROLE} as role, student_code, is_active,
            role = 'head' and id is not distinct from (select secretary_id from academic_years where is_active limit 1) as acting_secretary
       from users where id = $1`, [
      Number(payload.sub),
    ])
    const u = rows[0]
    if (!u || !u.is_active) throw unauthorized('Таны бүртгэл идэвхгүй эсвэл устгагдсан байна.')
    // Эрхийг токеноос биш DB-ээс авна: эрх солигдоход дахин нэвтрэхгүйгээр шууд шинэ эрхээр ажиллана (2026-12)
    req.user = { id: u.id, email: u.email, full_name: u.full_name, role: u.role, student_code: u.student_code, acting_secretary: !!u.acting_secretary }

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets)
    if (roles && !roles.includes(u.role) && !(u.acting_secretary && roles.includes('secretary'))) throw forbidden()
    return true
  }
}

/** Улирлын нарийн бичиг: идэвхтэй улиралд томилогдсон багш тэр улиралд л нарийн бичгийн эрхтэй (users.role нь «advisor» хэвээр).
 *  Улирал солигдоход дахин нэвтрэхгүйгээр шууд багшийн эрх рүү буцна. */
export const EFFECTIVE_ROLE = `(case when users.role = 'advisor' and users.id = (select secretary_id from academic_years where is_active limit 1)
  then 'secretary'::user_role else users.role end)`

/** Нэвтэрсэн хэрэглэгчийн нэрээр транзакц (аудит, trigger-ийн эрх: app.user_id / app.role). */
export function asUser<T>(db: Database, user: AuthUser, fn: (q: Queryable) => Promise<T>): Promise<T> {
  // DB trigger-үүд зөвхөн 'secretary'-г шалгадаг (эрхлэгчийг биш) тул томилогдсон эрхлэгчийг нарийн бичгээр дамжуулна
  return db.tx({ userId: user.id, role: user.acting_secretary ? 'secretary' : user.role }, fn)
}
