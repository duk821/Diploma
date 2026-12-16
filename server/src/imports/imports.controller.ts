// Тэнхимийн Excel импорт (багш нар + профайл зураг + сэдвийн сан), багшийн жагсаалт, профайл зураг.
// Урьдчилан харах ба оруулах нь ижил логик: preview нь бүх зүйлийг транзакцид хийгээд буцаана (rollback).
import { randomBytes } from 'node:crypto'
import { Controller, Get, Inject, Param, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import { CONFIG, DATABASE } from '../di.js'
import type { Config } from '../config.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, notFound } from '../common/errors.js'
import { parseId } from '../common/validation.js'
import { hashPassword } from '../auth/tokens.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { MAX_UPLOAD_BYTES, parseWorkbook, type Issue, type Parsed } from './parse.js'

export interface ImportResult {
  committed: boolean
  teachers: { created: number; updated: number; photos: number }
  topics: { created: number; skipped: number }
  errors: Issue[]
  warnings: Issue[]
}
class Rollback extends Error {
  constructor(readonly result: ImportResult) {
    super('rollback')
  }
}
const STAFF_SQL = `('head', 'secretary', 'advisor')`
const TEACHERS_SHEET = 'Багш нар'
const TOPICS_SHEET = 'Дипломын сэдвүүд'

@Controller()
export class ImportsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** POST /imports?commit=1 — commit-гүй бол зөвхөн урьдчилан харна. Алдаатай мөр байвал юу ч хадгалахгүй. */
  @Post('imports')
  @Roles('head', 'secretary', 'admin')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  async import(@CurrentUser() user: AuthUser, @UploadedFile() file: { buffer: Buffer } | undefined, @Query('commit') commit?: string) {
    if (!file?.buffer?.length) throw badRequest('Файл сонгоно уу (.xlsx эсвэл зурагтай .zip).')
    let parsed: Parsed
    try {
      parsed = await parseWorkbook(file.buffer)
    } catch (e) {
      throw badRequest((e as Error).message)
    }
    // Шинэ багшийн нууц үг хэнд ч мэдэгдэхгүй; хэрэглэгчийн хуудаснаас «нууц үг шинэчлэх»-ээр олгоно
    const hash = await hashPassword(randomBytes(32).toString('base64url'), this.config.bcryptCost)
    const save = commit === '1' || commit === 'true'
    try {
      return await asUser(this.db, user, async (q) => {
        const result = await apply(q, parsed, hash)
        result.committed = save && result.errors.length === 0
        if (!result.committed) throw new Rollback(result)
        return result
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
  }

  /** Багш нар (design pg-teachers): идэвхтэй багш, удирдаж буй оюутан, нээлттэй сэдвийн тоо. */
  @Get('teachers')
  async teachers(@CurrentUser() user: AuthUser, @Query('with') extra?: string) {
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(
        `select u.id, u.full_name, u.role, u.email, u.position, u.degree, u.room, u.research, u.courses, u.bio,
                exists (select 1 from user_photos p where p.user_id = u.id) as has_photo,
                (select count(*)::int from projects p join project_members m on m.project_id = p.id
                  join academic_years y on y.id = p.academic_year_id and y.is_active
                  where p.advisor_id = u.id and p.status = 'approved') as advising,
                (select count(*)::int from topics t join academic_years y on y.id = t.academic_year_id and y.is_active
                  where t.proposed_by = u.id and t.status = 'open') as open_topics
           from users u
          where u.is_active and (u.role in ${STAFF_SQL} or ($1 and u.role = 'reviewer'))
          order by (u.role = 'head') desc, u.full_name`,
        [extra === 'reviewers'],
      ),
    )
    return { teachers: rows }
  }

  /** Профайл зураг: зөвхөн нэвтэрсэн хэрэглэгчид (global guard). */
  @Get('people/:id/photo')
  async photo(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Res({ passthrough: true }) res: Response) {
    const id = parseId(raw)
    const { rows } = await asUser(this.db, user, (q) => q.query<{ mime_type: string; data: Buffer }>(`select mime_type, data from user_photos where user_id = $1`, [id]))
    if (!rows[0]) throw notFound('Зураг алга.')
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return new StreamableFile(Buffer.from(rows[0].data), { type: rows[0].mime_type })
  }
}

/** Мөр бүрийг шийднэ. Багшийг имэйлээр upsert, сэдвийг (улирал, нэр)-ээр давхардуулахгүй. */
async function apply(q: Queryable, p: Parsed, hash: string): Promise<ImportResult> {
  const r: ImportResult = { committed: false, teachers: { created: 0, updated: 0, photos: 0 }, topics: { created: 0, skipped: 0 }, errors: [...p.errors], warnings: [...p.warnings] }

  for (const t of p.teachers) {
    const { rows } = await q.query<{ id: number; role: string }>(`select id, role from users where lower(email) = $1`, [t.email])
    const old = rows[0]
    if (old && old.role === 'student') {
      r.errors.push({ sheet: TEACHERS_SHEET, row: t.row, message: `${t.email} оюутны бүртгэлтэй тул багшаар оруулахгүй.` })
      continue
    }
    if (old && old.role !== t.role) r.warnings.push({ sheet: TEACHERS_SHEET, row: t.row, message: `${t.full_name}: системд эрх нь өөр тул эрхийг өөрчлөөгүй (Хэрэглэгчид хуудаснаас солино).` })
    const fields = [t.full_name, t.position, t.degree, t.phone, t.room, t.organization, t.research, t.courses, t.bio, t.is_active]
    let id: number
    if (old) {
      await q.query(
        `update users set full_name=$2, position=$3, degree=$4, phone=coalesce($5, phone), room=$6, organization=$7, research=$8, courses=$9, bio=$10, is_active=$11, updated_at=now() where id=$1`,
        [old.id, ...fields],
      )
      id = old.id
      r.teachers.updated++
    } else {
      const ins = await q.query<{ id: number }>(
        `insert into users (full_name, position, degree, phone, room, organization, research, courses, bio, is_active, email, role, password_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
        [...fields, t.email, t.role, hash],
      )
      id = ins.rows[0].id
      r.teachers.created++
    }
    if (t.photo) {
      await q.query(
        `insert into user_photos (user_id, mime_type, data) values ($1,$2,$3)
         on conflict (user_id) do update set mime_type = excluded.mime_type, data = excluded.data, updated_at = now()`,
        [id, t.photo.mime, t.photo.data],
      )
      r.teachers.photos++
    }
  }

  const { rows: types } = await q.query<{ code: string; name: string }>(`select code, name from thesis_types`)
  const seen = new Set<string>()
  for (const t of p.topics) {
    const err = (message: string) => r.errors.push({ sheet: TOPICS_SHEET, row: t.row, message })
    const { rows: years } = await q.query<{ id: number }>(`select id from academic_years where name = $1 and semester = $2`, [t.year_name, t.semester])
    if (!years[0]) {
      err(`${t.year_name} ${t.semester === 1 ? 'намар' : 'хавар'} улирал системд алга. Тохиргоо хуудаснаас эхлээд үүсгэнэ үү.`)
      continue
    }
    const type = types.find((x) => x.name.toLowerCase() === t.thesis_type_name.toLowerCase())
    if (!type) {
      err(`«${t.thesis_type_name}» дипломын төрөл танигдсангүй (${types.map((x) => x.name).join(', ')}).`)
      continue
    }
    const proposer = await findStaff(q, t.proposer_name)
    let proposedBy = proposer.id
    if (!proposedBy) {
      // Оюутны санал болгосон сэдэвт оюутан тодорхойгүй: ментор багшийн нэрээр бүртгэнэ
      const advisor = t.advisor_name ? await findStaff(q, t.advisor_name) : { id: null, issue: null }
      if (!advisor.id) {
        err(proposer.issue ?? `«${t.proposer_name}» санал болгогч олдсонгүй.`)
        continue
      }
      proposedBy = advisor.id
      r.warnings.push({ sheet: TOPICS_SHEET, row: t.row, message: `«${t.proposer_name}» системд алга тул ментор багш ${t.advisor_name}-ийн нэрээр бүртгэв.` })
    }
    const key = `${years[0].id}|${t.title.toLowerCase().replace(/\s+/g, ' ')}`
    const dup = await q.query(`select 1 from topics where academic_year_id = $1 and lower(regexp_replace(btrim(title), '\\s+', ' ', 'g')) = $2`, [years[0].id, key.split('|')[1]])
    if (seen.has(key) || dup.rows.length) {
      r.topics.skipped++
      r.warnings.push({ sheet: TOPICS_SHEET, row: t.row, message: `«${t.title}» аль хэдийн байгаа тул алгасав.` })
      continue
    }
    seen.add(key)
    await q.query(
      `insert into topics (academic_year_id, thesis_type, title, title_en, problem, objective, expected_result, organization, proposed_by, status, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, coalesce($11::date::timestamptz, now()))`,
      [years[0].id, type.code, t.title, t.title_en, t.problem, t.objective, t.expected_result, t.organization, proposedBy, t.status, t.created_at],
    )
    r.topics.created++
  }
  return r
}

/** Нэрээр (Н.Саранчимэг) идэвхтэй багшийг олно; давхардвал алдаа. */
async function findStaff(q: Queryable, name: string): Promise<{ id: number | null; issue: string | null }> {
  const { rows } = await q.query<{ id: number }>(`select id from users where lower(btrim(full_name)) = lower(btrim($1)) and role in ${STAFF_SQL}`, [name])
  if (rows.length > 1) return { id: null, issue: `«${name}» нэртэй ${rows.length} багш байна; нэрийг тодруулна уу.` }
  return { id: rows[0]?.id ?? null, issue: null }
}
