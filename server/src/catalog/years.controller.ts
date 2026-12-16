// Хичээлийн жил/улирал ба дипломын төрөл. Тохируулах: эрхлэгч, нарийн бичиг. Унших: бүх нэвтэрсэн.
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { badRequest, forbidden, HttpError, notFound } from '../common/errors.js'
import { isoDate, parseId, text } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const yearSchema = z
  .object({
    name: text(20).regex(/^\d{4}-\d{4}$/, { error: 'Хичээлийн жил 2025-2026 хэлбэртэй байна.' }),
    semester: z.union([z.literal(1), z.literal(2)], { error: 'Улирал 1 (намар) эсвэл 2 (хавар) байна.' }),
    start_date: isoDate,
    end_date: isoDate,
  })
  .refine((v) => v.start_date < v.end_date, { path: ['end_date'], error: 'Дуусах огноо эхлэхээс хойш байна.' })

/** 12 хүртэл шатлалт үсэг: үсэг давхардахгүй, доод оноо давхардахгүй, 0 заавал (оноо бүр үсэгтэй байх). */
const letterScale = z
  .array(z.object({ letter: z.string().trim().min(1).max(3), min: z.coerce.number().int().min(0).max(100) }))
  .min(1)
  .max(20)
  .refine((l) => new Set(l.map((x) => x.letter)).size === l.length, { error: 'Үсэг давхардсан байна.' })
  .refine((l) => new Set(l.map((x) => x.min)).size === l.length, { error: 'Доод оноо давхардсан байна.' })
  .refine((l) => l.some((x) => x.min === 0), { error: '0 онооноос эхэлсэн шатлал заавал байна.' })
  .transform((l) => [...l].sort((a, b) => b.min - a.min))

/** Цагийн тооцооны хувь (A-8): нэгж тутмын цаг. */
export const WORKLOAD_KEYS = ['topic_discussion', 'inspection', 'pre_defense', 'final_committee', 'review', 'chair', 'secretary', 'advisor'] as const
/** Дүн батлагдсан үед өөрчлөхгүй дүнгийн тохиргоо. */
const GRADE_KEYS = ['divergence_pct', 'advisor_load_max', 'pass_pct', 'delta_max', 'letter_scale', 'workload_rates']

/** Улирлын тохиргоо (logic.docx 4.13, 5.3): δ, ментор багшийн ачаалал, θ, Δmax, үсгэн шатлал. Түгжээг DB шалгана. */
const settingsSchema = z
  .object({
    divergence_pct: z.coerce.number().int().min(0, { error: '0–100 хооронд.' }).max(100, { error: '0–100 хооронд.' }),
    advisor_load_max: z.coerce.number().int().min(1, { error: '1-ээс багагүй.' }).max(100),
    pass_pct: z.coerce.number().int().min(0, { error: '0–100 хооронд.' }).max(100, { error: '0–100 хооронд.' }),
    delta_max: z.coerce.number().int().min(0, { error: '0–20 хооронд.' }).max(20, { error: '0–20 хооронд.' }),
    letter_scale: letterScale,
    // Өөрийн үнэлгээний босго (4.5)
    sa_min_credits: z.coerce.number().int().min(0).max(250, { error: '0–250 хооронд.' }),
    sa_min_gpa: z.coerce.number().min(0).max(4, { error: '0–4 хооронд.' }),
    sa_min_exam: z.coerce.number().int().min(0).max(100, { error: '0–100 хооронд.' }),
    sa_courses: z.string().trim().max(2000),
    secretary_id: z.coerce.number().int().positive().nullable(),
    review_days_before: z.coerce.number().int().min(0, { error: '0–30 хооронд.' }).max(30, { error: '0–30 хооронд.' }),
    workload_rates: z.partialRecord(z.enum(WORKLOAD_KEYS), z.coerce.number().min(0).max(100)),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })

@Controller()
export class YearsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('academic-years')
  async list(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, (q) => q.query(`select * from academic_years order by start_date desc`))
    return { academic_years: rows }
  }

  @Post('academic-years')
  @Roles('head', 'secretary')
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = yearSchema.parse(body)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(`insert into academic_years (name, semester, start_date, end_date) values ($1, $2, $3, $4) returning *`, [
        v.name,
        v.semester,
        v.start_date,
        v.end_date,
      ]),
    )
    return { academic_year: rows[0] }
  }

  /** Нэг л идэвхтэй улирал: бусдыг идэвхгүй болгоод энийг идэвхжүүлнэ (нэг транзакц). */
  @Post('academic-years/:id/activate')
  @Roles('head', 'secretary')
  @HttpCode(200)
  async activate(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const { rows } = await asUser(this.db, user, async (q) => {
      await q.query(`update academic_years set is_active = false where is_active and id <> $1`, [id])
      return q.query(`update academic_years set is_active = true where id = $1 returning *`, [id])
    })
    if (!rows[0]) throw notFound('Хичээлийн жил олдсонгүй.')
    return { academic_year: rows[0] }
  }

  @Patch('academic-years/:id')
  @Roles('head', 'secretary')
  async settings(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = settingsSchema.parse(body)
    if (v.secretary_id !== undefined && user.role !== 'head') throw forbidden('Төгсөлтийн нарийн бичгийг тэнхимийн эрхлэгч томилно.')
    const sets: string[] = []
    const params: unknown[] = []
    for (const [key, value] of Object.entries(v)) sets.push(`${key} = $${params.push(typeof value === 'object' && value !== null ? JSON.stringify(value) : value)}`)
    const { rows } = await asUser(this.db, user, async (q) => {
      const y = await q.query<{ grade_status: string }>(`select grade_status from academic_years where id = $1`, [id])
      if (!y.rows[0]) throw notFound('Хичээлийн жил олдсонгүй.')
      if (y.rows[0].grade_status === 'approved' && GRADE_KEYS.some((k) => k in v)) {
        throw new HttpError(409, 'grades_approved', 'Дүн батлагдсан тул дүнгийн тохиргоог өөрчлөхгүй. Эрхлэгч эхлээд дахин нээнэ.')
      }
      if (v.secretary_id) {
        const ok = await q.query(`select 1 from users where id = $1 and is_active and role in ('advisor', 'head', 'secretary')`, [v.secretary_id])
        if (!ok.rows[0]) throw badRequest('Нарийн бичгээр зөвхөн идэвхтэй багш томилно.', { secretary_id: 'Идэвхтэй багш сонгоно уу.' })
      }
      // Нарийн бичгийн эрх томилгоог дагана: өмнө томилогдсон нь багш болж, шинэ нь (эрхлэгч биш бол) нарийн бичиг болно.
      // Томилгоогоор биш үүссэн нарийн бичгийн данс (жишээ нь тэнхимийн нийтлэг данс) хөндөгдөхгүй.
      if (v.secretary_id !== undefined) {
        await q.query(
          `update users set role = 'advisor' where role = 'secretary' and id is distinct from $2
              and id = (select secretary_id from academic_years where id = $1)`,
          [id, v.secretary_id],
        )
        if (v.secretary_id) await q.query(`update users set role = 'secretary' where id = $1 and role = 'advisor'`, [v.secretary_id])
      }
      return q.query(`update academic_years set ${sets.join(', ')} where id = $${params.push(id)} returning *`, params)
    })
    if (!rows[0]) throw notFound('Хичээлийн жил олдсонгүй.')
    return { academic_year: rows[0] }
  }

  @Get('thesis-types')
  async thesisTypes(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, (q) => q.query(`select * from thesis_types order by name`))
    return { thesis_types: rows }
  }
}
