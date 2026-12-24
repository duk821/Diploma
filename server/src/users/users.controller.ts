// UC1 — хэрэглэгч удирдах: жагсаах, үүсгэх, эрх/мэдээлэл өөрчлөх, нууц үг шинэчлэх (FR-02, FR-03)
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common'
import { CONFIG, DATABASE } from '../di.js'
import type { Config } from '../config.js'
import type { Database } from '../db/database.js'
import { forbidden, notFound } from '../common/errors.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { hashPassword } from '../auth/tokens.js'
import { createUserSchema, idParam, listUsersQuery, resetPasswordSchema, updateUserSchema, USER_COLUMNS } from './schemas.js'

@Controller('users')
@Roles('secretary', 'head', 'admin', 'dept_assistant')
export class UsersController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const f = listUsersQuery.parse(query)
    // Гадны комиссын гишүүд системийн хэрэглэгч биш (холбоосоор л үнэлнэ): зөвхөн «Бусад» ангилалд гарна
    const where: string[] = [
      f.group === 'teacher' ? `role in ('advisor', 'head')` : f.group === 'student' ? `role = 'student'` : f.group === 'other' ? `role not in ('advisor', 'head', 'student')` : `role <> 'external'`,
    ]
    const params: unknown[] = []
    if (f.role) {
      params.push(f.role)
      where.push(`role = $${params.length}`)
    }
    if (f.active) {
      params.push(f.active === 'true')
      where.push(`is_active = $${params.length}`)
    }
    if (f.q) {
      params.push(`%${f.q.toLowerCase()}%`)
      where.push(`(lower(full_name) like $${params.length} or lower(email) like $${params.length} or lower(coalesce(student_code, '')) like $${params.length})`)
    }
    const sql = `select ${USER_COLUMNS} from users ${where.length ? `where ${where.join(' and ')}` : ''} order by role, full_name`
    const { rows } = await asUser(this.db, user, (q) => q.query(sql, params))
    return { users: rows }
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = createUserSchema.parse(body)
    const hash = await hashPassword(v.password, this.config.bcryptCost)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(
        `insert into users (email, password_hash, full_name, role, student_code, phone, position, organization)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${USER_COLUMNS}`,
        [v.email, hash, v.full_name, v.role, v.student_code ?? null, v.phone ?? null, v.position ?? null, v.organization ?? null],
      ),
    )
    return { user: rows[0] }
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') rawId: string, @Body() body: unknown) {
    const id = idParam.parse(rawId)
    const v = updateUserSchema.parse(body)
    if (id === user.id && (v.role !== undefined || v.is_active === false)) {
      throw forbidden('Өөрийн эрх, идэвхтэй байдлыг өөрчлөх боломжгүй.')
    }
    const sets: string[] = []
    const params: unknown[] = []
    // Түлхүүрүүд zod schema-аар хязгаарлагдсан тул SQL-д шууд оруулах нь аюулгүй.
    for (const [key, value] of Object.entries(v)) {
      params.push(value)
      sets.push(`${key} = $${params.length}`)
    }
    params.push(id)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(`update users set ${sets.join(', ')} where id = $${params.length} returning ${USER_COLUMNS}`, params),
    )
    if (!rows[0]) throw notFound('Хэрэглэгч олдсонгүй.')
    return { user: rows[0] }
  }

  @Post(':id/reset-password')
  @HttpCode(204)
  async resetPassword(@CurrentUser() user: AuthUser, @Param('id') rawId: string, @Body() body: unknown) {
    const id = idParam.parse(rawId)
    const { password } = resetPasswordSchema.parse(body)
    const hash = await hashPassword(password, this.config.bcryptCost)
    const { rows } = await asUser(this.db, user, (q) => q.query(`update users set password_hash = $1 where id = $2 returning id`, [hash, id]))
    if (!rows[0]) throw notFound('Хэрэглэгч олдсонгүй.')
  }
}
