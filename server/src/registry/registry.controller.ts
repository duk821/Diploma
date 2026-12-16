// Төгсөгчийн бүртгэл ба өөрийн үнэлгээ (logic.docx 4.5). Маягт: submitted → approved / returned.
// Өөрийн үнэлгээ: оюутан өөрөө оруулна; босго хангаагүй бол хаахгүй, тэнхимийн жагсаалтад анхааруулга (flags).
import { Body, Controller, Get, Header, Inject, Param, Patch, Put, Query, StreamableFile } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId } from '../common/access.js'
import { toCsv } from '../common/csv.js'
import { optionalText, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { managerIds, notify } from '../notify/notify.js'

const MANAGERS = ['head', 'secretary'] as const
const longText = (max: number) => z.string().trim().max(max).default('')
const regSchema = z.object({
  phone: z.string({ error: 'Утсаа оруулна уу.' }).trim().regex(/^[0-9+\-\s]{6,20}$/, { error: 'Утасны дугаар буруу.' }),
  thesis_type: z.string({ error: 'Дипломын төрлөө сонгоно уу.' }).min(1, { error: 'Дипломын төрлөө сонгоно уу.' }),
  organization: optionalText(200),
  interests: longText(2000),
  skills: longText(2000),
  team_note: longText(2000),
  preferred_advisor_id: z.coerce.number().int().positive().nullish(),
})
const decisionSchema = z
  .object({ status: z.enum(['approved', 'returned'], { error: 'Шийдвэрээ сонгоно уу.' }), comment: z.string().trim().max(2000).optional() })
  .refine((v) => v.status !== 'returned' || (v.comment?.length ?? 0) >= 3, { path: ['comment'], error: 'Буцаах шалтгаанаа бичнэ үү.' })
const saSchema = z.object({
  credits: z.coerce.number({ error: 'Кредит тоо байна.' }).int().min(0).max(250, { error: '0–250 хооронд.' }),
  gpa: z.coerce.number({ error: 'ҮГД тоо байна.' }).min(0).max(4, { error: '0–4 хооронд.' }),
  exam_score: z.coerce.number().int().min(0).max(100, { error: '0–100 хооронд.' }).nullish(),
  courses_done: z.array(z.string().trim().min(1).max(20)).max(50).default([]),
})
const listSchema = z.object({ status: z.enum(['none', 'submitted', 'approved', 'returned']).optional(), q: z.string().trim().max(100).optional() })

interface Thresholds {
  sa_min_credits: number
  sa_min_gpa: number
  sa_min_exam: number
  sa_courses: string
}
interface SelfAssessment {
  credits: number
  gpa: number
  exam_score: number | null
  courses_done: string[]
}
export interface Course {
  code: string
  name: string
}

/** «КОД Нэр» мөр бүрээс; хоосон мөрийг алгасна. */
export const parseCourses = (text: string): Course[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [code, ...rest] = l.split(/\s+/)
      return { code: code.toUpperCase(), name: rest.join(' ') }
    })

/** Хангаагүй босго бүр нэг анхааруулга. */
export function saFlags(sa: SelfAssessment | null, t: Thresholds): string[] {
  if (!sa) return ['Өөрийн үнэлгээ бөглөөгүй']
  const f: string[] = []
  if (sa.credits < t.sa_min_credits) f.push(`Кредит ${sa.credits} < ${t.sa_min_credits}`)
  if (Number(sa.gpa) < Number(t.sa_min_gpa)) f.push(`ҮГД ${Number(sa.gpa).toFixed(2)} < ${Number(t.sa_min_gpa).toFixed(2)}`)
  if (sa.exam_score === null) f.push('Нэгдсэн шалгалт өгөөгүй')
  else if (sa.exam_score < t.sa_min_exam) f.push(`Нэгдсэн шалгалт ${sa.exam_score} < ${t.sa_min_exam}`)
  for (const c of parseCourses(t.sa_courses)) if (!sa.courses_done.includes(c.code)) f.push(`${c.code} ${c.name} судлаагүй`.trim())
  return f
}

@Controller()
export class RegistryController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('registrations/me')
  @Roles('student')
  async mine(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const r = await q.query(`select * from registrations where student_id = $1 and academic_year_id = $2`, [user.id, year])
      const advisors = await q.query(`select id, full_name from users where is_active and role in ('advisor', 'head', 'secretary') order by full_name`)
      const types = await q.query(`select code, name from thesis_types order by name`)
      return { registration: r.rows[0] ?? null, advisors: advisors.rows, thesis_types: types.rows }
    })
  }

  /** Илгээх бүрт submitted; батлагдсаныг оюутан засахгүй. */
  @Put('registrations/me')
  @Roles('student')
  async save(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = regSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const cur = await q.query<{ status: string }>(`select status from registrations where student_id = $1 and academic_year_id = $2`, [user.id, year])
      if (cur.rows[0]?.status === 'approved') throw forbidden('Батлагдсан бүртгэлийг засахгүй. Тэнхимд хандана уу.')
      if (v.preferred_advisor_id) {
        const a = await q.query(`select 1 from users where id = $1 and is_active and role in ('advisor', 'head', 'secretary')`, [v.preferred_advisor_id])
        if (!a.rows[0]) throw badRequest('Оруулсан мэдээллээ шалгана уу.', { preferred_advisor_id: 'Багш олдсонгүй.' })
      }
      const { rows } = await q.query(
        `insert into registrations (student_id, academic_year_id, phone, thesis_type, organization, interests, skills, team_note, preferred_advisor_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (student_id, academic_year_id) do update set phone = excluded.phone, thesis_type = excluded.thesis_type,
           organization = excluded.organization, interests = excluded.interests, skills = excluded.skills, team_note = excluded.team_note,
           preferred_advisor_id = excluded.preferred_advisor_id, status = 'submitted', comment = null, decided_by = null, decided_at = null
         returning *`,
        [user.id, year, v.phone, v.thesis_type, v.organization ?? null, v.interests, v.skills, v.team_note, v.preferred_advisor_id ?? null],
      )
      return { registration: rows[0] }
    })
  }

  @Get('self-assessment/me')
  @Roles('student')
  async saMine(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, (q) => this.loadSa(q, user.id))
  }

  @Put('self-assessment/me')
  @Roles('student')
  async saSave(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = saSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const codes = [...new Set(v.courses_done.map((c) => c.toUpperCase()))]
      const before = await this.loadSa(q, user.id)
      await q.query(
        `insert into self_assessments (student_id, academic_year_id, credits, gpa, exam_score, courses_done) values ($1, $2, $3, $4, $5, $6)
         on conflict (student_id, academic_year_id) do update set credits = excluded.credits, gpa = excluded.gpa,
           exam_score = excluded.exam_score, courses_done = excluded.courses_done`,
        [user.id, year, v.credits, v.gpa, v.exam_score ?? null, JSON.stringify(codes)],
      )
      const after = await this.loadSa(q, user.id)
      // Анх бөглөхөд эсвэл өмнө нь хангаж байсан бол л тэнхимд мэдэгдэнэ (засвар бүрд давтахгүй)
      if (after.flags.length && (!before.self_assessment || !before.flags.length)) {
        await notify(q, await managerIds(q), {
          kind: 'registration',
          title: `${user.full_name}: өөрийн үнэлгээнд анхаарах зүйл байна`,
          body: after.flags.join('; '),
          link: '/registry',
        })
      }
      return after
    })
  }

  /** Идэвхтэй оюутан бүр нэг мөр (бүртгүүлээгүй бол status = 'none'). */
  @Get('registrations')
  @Roles(...MANAGERS)
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const f = listSchema.parse(query)
    return asUser(this.db, user, async (q) => {
      const rows = await this.loadList(q)
      const needle = f.q?.toLowerCase()
      const counts = { all: rows.length, none: 0, submitted: 0, approved: 0, returned: 0, flagged: rows.filter((r) => r.flags.length).length }
      for (const r of rows) counts[r.status]++
      return {
        counts,
        rows: rows.filter(
          (r) => (!f.status || r.status === f.status) && (!needle || `${r.full_name} ${r.student_code} ${r.email}`.toLowerCase().includes(needle)),
        ),
      }
    })
  }

  @Patch('registrations/:id')
  @Roles(...MANAGERS)
  async decide(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = decisionSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ student_id: number }>(
        `update registrations set status = $2, comment = $3, decided_by = $4, decided_at = now() where id = $1 returning student_id`,
        [id, v.status, v.comment || null, user.id],
      )
      if (!rows[0]) throw notFound('Бүртгэл олдсонгүй.')
      await notify(q, [rows[0].student_id], {
        kind: 'registration',
        title: `Төгсөгчийн бүртгэл: ${v.status === 'approved' ? 'баталгаажлаа' : 'буцаагдсан'}`,
        body: v.comment ?? '',
        link: '/registry',
      })
      return { row: (await this.loadList(q)).find((r) => r.id === id) }
    })
  }

  @Get('registrations/export.xlsx')
  @Roles(...MANAGERS)
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @Header('Content-Disposition', 'attachment; filename="registrations.xlsx"')
  async export(@CurrentUser() user: AuthUser) {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Төгсөгчид')
    ws.addRows(await this.table(user))
    ws.getRow(1).font = { bold: true }
    return new StreamableFile(Buffer.from(await wb.xlsx.writeBuffer()))
  }

  @Get('registrations/export.csv')
  @Roles(...MANAGERS)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="students.csv"')
  async exportCsv(@CurrentUser() user: AuthUser) {
    return toCsv(await this.table(user))
  }

  /** Оюутны мэдээллийн хүснэгт (Excel, CSV-д ижил). */
  private async table(user: AuthUser): Promise<unknown[][]> {
    const rows = await asUser(this.db, user, (q) => this.loadList(q))
    const label = { none: 'Бөглөөгүй', submitted: 'Илгээсэн', approved: 'Баталсан', returned: 'Буцаасан' }
    return [
      ['Оюутан', 'Код', 'Имэйл', 'Утас', 'Төлөв', 'Дипломын төрөл', 'Байгууллага', 'Сонирхол', 'Ур чадвар', 'Багийн тэмдэглэл', 'Хүссэн ментор багш', 'Кредит', 'ҮГД', 'Нэгдсэн шалгалт', 'Анхааруулга', 'Тэнхимийн тайлбар'],
      ...rows.map((r) => [r.full_name, r.student_code, r.email, r.phone, label[r.status], r.thesis_type_name, r.organization, r.interests, r.skills, r.team_note, r.preferred_advisor_name,
        r.credits, r.gpa === null ? null : Number(r.gpa), r.exam_score, r.flags.join('; '), r.comment]),
    ]
  }

  private async loadSa(q: Queryable, uid: number) {
    const y = await q.query<Thresholds & { id: number }>(`select id, sa_min_credits, sa_min_gpa, sa_min_exam, sa_courses from academic_years where is_active`)
    if (!y.rows[0]) throw notFound('Идэвхтэй хичээлийн жил/улирал тохируулаагүй байна. Нарийн бичигт хандана уу.')
    const t = y.rows[0]
    const s = await q.query<SelfAssessment>(`select credits, gpa, exam_score, courses_done from self_assessments where student_id = $1 and academic_year_id = $2`, [uid, t.id])
    const sa = s.rows[0] ?? null
    return {
      self_assessment: sa && { ...sa, gpa: Number(sa.gpa) },
      thresholds: { min_credits: t.sa_min_credits, min_gpa: Number(t.sa_min_gpa), min_exam: t.sa_min_exam, courses: parseCourses(t.sa_courses) },
      flags: saFlags(sa, t),
    }
  }

  private async loadList(q: Queryable) {
    const year = await activeYearId(q)
    const t = (await q.query<Thresholds>(`select sa_min_credits, sa_min_gpa, sa_min_exam, sa_courses from academic_years where id = $1`, [year])).rows[0]
    const { rows } = await q.query<{
      id: number | null; student_id: number; full_name: string; student_code: string; email: string; status: 'none' | 'submitted' | 'approved' | 'returned'
      phone: string | null; thesis_type_name: string | null; organization: string | null; interests: string | null; skills: string | null; team_note: string | null
      preferred_advisor_name: string | null; comment: string | null; updated_at: string | null
      credits: number | null; gpa: number | null; exam_score: number | null; courses_done: string[] | null
    }>(
      `select r.id, u.id as student_id, u.full_name, u.student_code, u.email, coalesce(r.status, 'none') as status,
              r.phone, tt.name as thesis_type_name, r.organization, r.interests, r.skills, r.team_note, a.full_name as preferred_advisor_name,
              r.comment, r.updated_at, s.credits, s.gpa, s.exam_score, s.courses_done
         from users u
         left join registrations r on r.student_id = u.id and r.academic_year_id = $1
         left join thesis_types tt on tt.code = r.thesis_type
         left join users a on a.id = r.preferred_advisor_id
         left join self_assessments s on s.student_id = u.id and s.academic_year_id = $1
        where u.role = 'student' and u.is_active
        order by case coalesce(r.status, 'none') when 'submitted' then 0 when 'returned' then 1 when 'none' then 2 else 3 end, u.full_name`,
      [year],
    )
    return rows.map((r) => ({
      ...r,
      flags: saFlags(r.credits === null ? null : { credits: r.credits, gpa: Number(r.gpa), exam_score: r.exam_score, courses_done: r.courses_done ?? [] }, t),
    }))
  }
}
