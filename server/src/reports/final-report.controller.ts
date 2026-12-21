// Дипломын хамгаалалтын эцсийн тайлан (тэнхимийн загвар): нарийн бичиг гараар оруулах мэдээллийг бөглөж, бусдыг систем
// автоматаар нэгтгэнэ (оюутан/сэдэв, хуваарь, комисс, дүн, цагийн тооцоо). Эрхлэгч харж, татна.
import { Body, Controller, Get, Inject, Put, Query, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { activeYearId } from '../common/access.js'
import { isoDate } from '../common/validation.js'
import { attachment } from '../common/docx.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { finalReportDocx, loadFinalReport, WORKLOAD_KEYS } from './final-report.js'
import { workloadWorkbook } from './workload-xlsx.js'
import { badRequest } from '../common/errors.js'
import { milestoneWorkbook } from './grades-xlsx.js'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const yearQuery = z.object({ year_id: z.coerce.number().int().positive().optional() })
const str = (max: number) => z.string().trim().max(max, { error: `${max} тэмдэгтээс ихгүй байна.` }).default('')
const formSchema = z.object({
  report_date: isoDate.nullable(),
  decree_date: isoDate.nullable(),
  decree_no: str(40),
  topic_discussion_date: isoDate.nullable(),
  inspection_rooms: str(120),
  talk_minutes: z.coerce.number({ error: 'Минут тоо байна.' }).int().min(1, { error: '1–120 минут.' }).max(120, { error: '1–120 минут.' }).default(15),
  course_code: str(20),
})

// Цагийн тооцооны засвар: { user_id: { багана: кредит | null } }; null = засварыг арилгаж автомат утга руу буцна
const credit = z.coerce.number({ error: 'Тоо оруулна уу.' }).min(0, { error: '0–100.' }).max(100, { error: '0–100.' })
const overridesSchema = z.object({
  overrides: z.record(z.string().regex(/^\d+$/), z.partialRecord(z.enum(WORKLOAD_KEYS as [string, ...string[]]), credit.nullable())),
})

@Controller('final-report')
@Roles('head', 'secretary')
export class FinalReportController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async get(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => loadFinalReport(q, f.year_id ?? (await activeYearId(q))))
  }

  /** Гараар оруулах мэдээлэл; хадгалсан нарийн бичиг «Тайлан бэлтгэсэн» болно. */
  @Put()
  @Roles('secretary')
  async save(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Body() body: unknown) {
    const f = yearQuery.parse(raw)
    const v = formSchema.parse(body ?? {})
    return asUser(this.db, user, async (q) => {
      const year = f.year_id ?? (await activeYearId(q))
      await q.query(
        `insert into final_reports (academic_year_id, report_date, decree_date, decree_no, topic_discussion_date, inspection_rooms, talk_minutes, course_code, prepared_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (academic_year_id) do update set report_date = excluded.report_date, decree_date = excluded.decree_date, decree_no = excluded.decree_no,
           topic_discussion_date = excluded.topic_discussion_date, inspection_rooms = excluded.inspection_rooms, talk_minutes = excluded.talk_minutes,
           course_code = excluded.course_code, prepared_by = excluded.prepared_by, updated_at = now()`,
        [year, v.report_date, v.decree_date, v.decree_no, v.topic_discussion_date, v.inspection_rooms, v.talk_minutes, v.course_code || 'ISFP431', user.id],
      )
      return loadFinalReport(q, year)
    })
  }

  /** Эцсийн хамгаалалтын дүнгийн тайлан (.xlsx, тэнхимийн загвар): үнэлсэн оноо → үе шат бүрийн дүн, нийт, үсгэн үнэлгээ, статистик. */
  @Get('grades.xlsx')
  async xlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Res({ passthrough: true }) res: Response) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const year = f.year_id ?? (await activeYearId(q))
      const fd = await q.query<{ id: number }>(`select id from milestones where academic_year_id = $1 and code = 'final_defense'`, [year])
      if (!fd.rows[0]) throw badRequest('Эцсийн хамгаалалт тохируулаагүй байна.')
      const { name, buffer } = await milestoneWorkbook(q, fd.rows[0].id)
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', attachment(`Дипломын ${name}.xlsx`, 'grades.xlsx'))
      return new StreamableFile(buffer)
    })
  }

  /** Цагийн тооцооны засвар (нарийн бичиг). Бүх засварыг бүхэлд нь солино. */
  @Put('workload')
  @Roles('secretary')
  async saveWorkload(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Body() body: unknown) {
    const f = yearQuery.parse(raw)
    const v = overridesSchema.parse(body ?? {})
    // null-ийг хадгалахгүй; хоосон хэрэглэгчийг хасна
    const clean: Record<string, Record<string, number>> = {}
    for (const [uid, cells] of Object.entries(v.overrides)) {
      const kept = Object.fromEntries(Object.entries(cells).filter(([, x]) => x != null)) as Record<string, number>
      if (Object.keys(kept).length) clean[uid] = kept
    }
    return asUser(this.db, user, async (q) => {
      const ids = Object.keys(clean).map(Number)
      if (ids.length) {
        const ok = await q.query<{ n: number }>(`select count(*)::int as n from users where id = any($1::bigint[]) and role <> 'student'`, [ids])
        if (ok.rows[0].n !== ids.length) throw badRequest('Цагийн тооцоонд зөвхөн багш, ажилтан орно.')
      }
      const year = f.year_id ?? (await activeYearId(q))
      await q.query(
        `insert into final_reports (academic_year_id, workload_overrides, prepared_by) values ($1, $2::jsonb, $3)
         on conflict (academic_year_id) do update set workload_overrides = excluded.workload_overrides, prepared_by = excluded.prepared_by, updated_at = now()`,
        [year, JSON.stringify(clean), user.id],
      )
      return loadFinalReport(q, year)
    })
  }

  /** Цагийн тооцоо (.xlsx): тэнхимийн загвараар. */
  @Get('workload.xlsx')
  async workloadXlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Res({ passthrough: true }) res: Response) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const d = await loadFinalReport(q, f.year_id ?? (await activeYearId(q)))
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', attachment(`Diploma Цагийн тооцоо ${d.year.name} ${d.year.semester === 1 ? 'I' : 'II'} улирал.xlsx`, 'workload.xlsx'))
      return new StreamableFile(await workloadWorkbook(d))
    })
  }

  @Get('report.docx')
  async docx(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Res({ passthrough: true }) res: Response) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const d = await loadFinalReport(q, f.year_id ?? (await activeYearId(q)))
      res.setHeader('Content-Type', DOCX)
      res.setHeader('Content-Disposition', attachment(`МСМТ Дипломын хамгаалалт тайлан ${d.year.name}.docx`, `final-report-${d.year.id}.docx`))
      return new StreamableFile(await finalReportDocx(d))
    })
  }
}
