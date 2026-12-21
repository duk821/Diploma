// Дүнгийн нэгтгэл (logic.docx 4.12, 5.3, 5.4). Тооцоо v_student_grades-д, түгжээ DB trigger-т (assert_grades_open).
// Алхам: open → checked (нарийн бичиг «Тулгаж шалгасан») → approved (эрхлэгч «Батлах») → reopen (эрхлэгч, шалтгаантай) → open.
import { Body, Controller, Get, Header, HttpCode, Inject, Post, Put, Query, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import ExcelJS from 'exceljs'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest } from '../common/errors.js'
import { activeYearId } from '../common/access.js'
import { toCsv } from '../common/csv.js'
import { attachment } from '../common/docx.js'
import { milestoneWorkbook } from '../reports/grades-xlsx.js'
import { notify } from '../notify/notify.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

type GradeStatus = 'open' | 'checked' | 'approved'
const yearQuery = z.object({ year_id: z.coerce.number().int().positive().optional() })
const milestoneQuery = z.object({ milestone_id: z.coerce.number({ error: 'Үзлэгээ сонгоно уу.' }).int().positive() })
const criteriaQuery = yearQuery.extend({ milestone_id: z.coerce.number().int().positive().optional() })
const reopenSchema = z.object({ reason: z.string({ error: 'Шалтгаанаа бичнэ үү.' }).trim().min(3, { error: 'Шалтгаанаа бичнэ үү (≥3 тэмдэгт).' }).max(1000) })
const adjustSchema = z.object({
  student_id: z.coerce.number().int().positive(),
  delta: z.coerce.number().multipleOf(0.5, { error: '0.5-ын алхамтай.' }).min(-20).max(20),
  reason: z.string().trim().max(1000).default(''),
})

interface Year {
  id: number
  name: string
  semester: number
  grade_status: GradeStatus
  grade_checked_at: string | null
  grade_approved_at: string | null
  pass_pct: number
  delta_max: number
  divergence_pct: number
}
interface MilestoneCol {
  id: number
  code: string
  name: string
  max_score: number
}
interface Row {
  student_id: number
  full_name: string
  student_code: string
  project_id: number
  title: string
  advisor_name: string | null
  scores: { milestone_id: number; points: number | null; evaluator_count: number; spread_pct: number | null }[]
  total_points: number
  missing_count: number
  delta: number
  delta_reason: string | null
  postponed: boolean
  final_points: number | null
  letter: string | null
}
export interface Gradebook {
  year: Year
  milestones: MilestoneCol[]
  rows: Row[]
}

/** Эцсийн дүнгийн тайлбар: тоо/үсэг байхгүй үед яагаад гэдгийг заана (оролт бүр гаралттай). */
export const gradeNote = (r: Row) => (r.postponed ? 'Хойшилсон' : r.final_points === null ? `${r.missing_count} үе шат дутуу` : '')

@Controller('gradebook')
@Roles('head', 'secretary')
export class GradebookController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async get(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => this.load(q, f.year_id ?? (await activeYearId(q))))
  }

  /** Явцын үнэлгээний тайлан: эцсийн хамгаалалтаас бусад үе шатын оноо. Багш нар ч харж, татна (.xlsx нь үзлэг тус бүрээр, тэнхимийн загвар). */
  @Get('progress')
  @Roles('head', 'secretary', 'advisor', 'reviewer')
  async progress(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    return { table: progressTable(await this.get(user, raw)) }
  }

  @Get('progress.xlsx')
  @Roles('head', 'secretary', 'advisor', 'reviewer')
  async progressXlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Res({ passthrough: true }) res: Response) {
    const { milestone_id } = milestoneQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const { name, buffer } = await milestoneWorkbook(q, milestone_id)
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', attachment(`Дипломын ${name}.xlsx`, 'progress.xlsx'))
      return new StreamableFile(buffer)
    })
  }

  /** Үнэлэгч тус бүрийн нийт оноо (зөвхөн илгээсэн үнэлгээ). */
  @Get('detail')
  async detail(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = yearQuery.parse(raw)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `select et.project_id, t.title, et.milestone_id, m.name as milestone_name, m.sort_order, et.evaluator_id, u.full_name as evaluator_name,
                et.total, et.max_total, round(et.total / et.max_total * 100, 1) as percent
           from v_evaluator_totals et
           join projects p on p.id = et.project_id and p.status = 'approved'
           join topics t on t.id = p.topic_id
           join milestones m on m.id = et.milestone_id
           join users u on u.id = et.evaluator_id
          where p.academic_year_id = $1
          order by t.title, m.sort_order, u.full_name`,
        [f.year_id ?? (await activeYearId(q))],
      ),
    )
    return { evaluations: rows }
  }

  /** Шалгуураар задлах (#10): төсөл × шалгуурын илгээсэн үнэлгээний дундаж. milestone_id өгвөл тэр үзлэг. */
  @Get('criteria')
  async criteria(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = criteriaQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const year = f.year_id ?? (await activeYearId(q))
      const crit = await q.query<{ id: number; milestone_id: number; milestone_name: string; thesis_type: string; name: string; max_score: number }>(
        `select c.id, c.milestone_id, m.name as milestone_name, c.thesis_type, c.name, c.max_score
           from criteria c join milestones m on m.id = c.milestone_id
          where m.academic_year_id = $1 and ($2::bigint is null or m.id = $2) order by m.sort_order, c.thesis_type, c.sort_order`,
        [year, f.milestone_id ?? null],
      )
      const rows = await q.query<{ project_id: number; title: string; members: string; thesis_type: string; scores: Record<string, number> }>(
        `select p.id as project_id, t.title, t.thesis_type,
                coalesce((select string_agg(u.full_name, ', ' order by pm.is_leader desc) from project_members pm join users u on u.id = pm.student_id
                           where pm.project_id = p.id), '') as members,
                coalesce((select json_object_agg(x.criterion_id, x.avg) from (
                            select s.criterion_id, round(avg(s.score), 2) as avg from evaluation_scores s join evaluations e on e.id = s.evaluation_id
                             join criteria c on c.id = s.criterion_id
                             where e.project_id = p.id and e.status = 'submitted' and ($2::bigint is null or c.milestone_id = $2) group by s.criterion_id) x), '{}') as scores
           from projects p join topics t on t.id = p.topic_id
          where p.academic_year_id = $1 and p.status = 'approved' order by t.title`,
        [year, f.milestone_id ?? null],
      )
      // Шалгуур бүрийн дундаж хувь: аль шалгуур сул байгааг харуулна
      const averages = crit.rows.map((c) => {
        const xs = rows.rows.map((r) => r.scores[c.id]).filter((v): v is number => v != null)
        return { criterion_id: c.id, count: xs.length, avg: xs.length ? round(xs.reduce((a, b) => a + Number(b), 0) / xs.length) : null, pct: xs.length ? round((xs.reduce((a, b) => a + Number(b), 0) / xs.length / c.max_score) * 100) : null }
      })
      return { criteria: crit.rows, rows: rows.rows, averages }
    })
  }

  /** Статистик (#10): дүнгийн тархалт, үсэг, үе шат бүрийн дундаж/бага/их. */
  @Get('stats')
  async stats(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const g = await this.get(user, raw)
    const finals = g.rows.map((r) => r.final_points).filter((v): v is number => v !== null).map(Number)
    const letters: Record<string, number> = {}
    for (const r of g.rows) if (r.letter) letters[r.letter] = (letters[r.letter] ?? 0) + 1
    const bins = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i * 10 + 10, count: 0 }))
    for (const v of finals) bins[Math.min(9, Math.floor(v / 10))].count++
    const passLine = Number(g.year.pass_pct)
    return {
      students: g.rows.length,
      graded: finals.length,
      postponed: g.rows.filter((r) => r.postponed).length,
      incomplete: g.rows.filter((r) => !r.postponed && r.final_points === null).length,
      passed: finals.filter((v) => v >= passLine).length,
      average: finals.length ? round(finals.reduce((a, b) => a + b, 0) / finals.length) : null,
      median: median(finals),
      histogram: bins,
      letters,
      milestones: g.milestones.map((m) => {
        const xs = g.rows.map((r) => r.scores.find((s) => s.milestone_id === m.id)?.points).filter((v): v is number => v != null).map(Number)
        return { milestone_id: m.id, name: m.name, max_score: Number(m.max_score), count: xs.length, average: xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null, min: xs.length ? Math.min(...xs) : null, max: xs.length ? Math.max(...xs) : null }
      }),
    }
  }

  /** Багшийн ачаалал (#10): удирдсан төсөл, үнэлэх/үнэлсэн, шүүмж, комисс. Ачаалалгүй хүнийг харуулахгүй. */
  @Get('workload')
  async workload(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = yearQuery.parse(raw)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `with y as (select $1::bigint as id),
         pr as (select p.* from projects p, y where p.academic_year_id = y.id and p.status = 'approved'),
         ms as (select m.* from milestones m, y where m.academic_year_id = y.id)
         select u.id as user_id, u.full_name, u.role::text as role,
                (select count(*)::int from pr where pr.advisor_id = u.id) as advised,
                (select count(*)::int from pr join ms on ms.code <> 'review'
                  where u.role = 'head' or pr.advisor_id = u.id or exists (select 1 from committee_members c where c.milestone_id = ms.id and c.user_id = u.id)) as evaluations_due,
                (select count(*)::int from evaluations e join pr on pr.id = e.project_id where e.evaluator_id = u.id and e.status = 'submitted') as evaluations_done,
                (select count(*)::int from reviews r join pr on pr.id = r.project_id where r.reviewer_id = u.id) as reviews,
                (select count(*)::int from reviews r join pr on pr.id = r.project_id where r.reviewer_id = u.id and r.status = 'submitted') as reviews_done,
                (select count(*)::int from committee_members c join ms on ms.id = c.milestone_id where c.user_id = u.id) as committees
           from users u
          where u.is_active and u.role in ('advisor', 'head', 'reviewer', 'secretary')
          order by u.full_name`,
        [f.year_id ?? (await activeYearId(q))],
      ),
    )
    return { teachers: (rows as { advised: number; evaluations_due: number; reviews: number; committees: number }[]).filter((r) => r.advised + r.evaluations_due + r.reviews + r.committees > 0) }
  }

  /** Өөрчлөлтийн түүх: онооны audit_log + дүнгийн алхмууд. */
  @Get('history')
  async history(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const f = yearQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const year = f.year_id ?? (await activeYearId(q))
      const changes = await q.query(
        `select a.id, a.created_at, a.table_name, a.action, a.old_data, a.new_data, u.full_name as actor_name
           from audit_log a left join users u on u.id = a.actor_id
          where a.table_name in ('evaluation_scores', 'evaluations', 'reviews', 'grade_adjustments')
            and $1 = case a.table_name
                       when 'grade_adjustments' then (coalesce(a.new_data, a.old_data) ->> 'academic_year_id')::bigint
                       when 'evaluation_scores' then (select p.academic_year_id from evaluations e join projects p on p.id = e.project_id
                                                       where e.id = (coalesce(a.new_data, a.old_data) ->> 'evaluation_id')::bigint)
                       else (select academic_year_id from projects where id = (coalesce(a.new_data, a.old_data) ->> 'project_id')::bigint)
                     end
          order by a.id desc limit 300`,
        [year],
      )
      const events = await q.query(
        `select g.id, g.action, g.reason, g.created_at, u.full_name as actor_name
           from grade_events g left join users u on u.id = g.actor_id where g.academic_year_id = $1 order by g.id desc`,
        [year],
      )
      return { changes: changes.rows, events: events.rows }
    })
  }

  @Post('check')
  @Roles('secretary')
  @HttpCode(200)
  async check(@CurrentUser() user: AuthUser) {
    return this.transition(user, 'open', 'checked', null)
  }

  @Post('approve')
  @Roles('head')
  @HttpCode(200)
  async approve(@CurrentUser() user: AuthUser) {
    return this.transition(user, 'checked', 'approved', null)
  }

  @Post('reopen')
  @Roles('head')
  @HttpCode(200)
  async reopen(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { reason } = reopenSchema.parse(body)
    return this.transition(user, 'approved', 'open', reason)
  }

  /** Эрхлэгчийн Δ. delta = 0 бол тохируулгыг арилгана. Хязгаар ба түгжээг DB шалгана. */
  @Put('adjustments')
  @Roles('head')
  async adjust(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = adjustSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const { rows } = await q.query(
        `select 1 from project_members pm join projects p on p.id = pm.project_id
          where pm.student_id = $1 and p.academic_year_id = $2 and p.status = 'approved'`,
        [v.student_id, year],
      )
      if (!rows[0]) throw badRequest('Энэ оюутан идэвхтэй улиралд батлагдсан төсөлгүй.')
      if (v.delta === 0) {
        await q.query(`delete from grade_adjustments where academic_year_id = $1 and student_id = $2`, [year, v.student_id])
      } else {
        if (v.reason.length < 3) throw badRequest('Оруулсан мэдээллээ шалгана уу.', { reason: 'Шалтгаан заавал (≥3 тэмдэгт).' })
        await q.query(
          `insert into grade_adjustments (academic_year_id, student_id, delta, reason, set_by) values ($1, $2, $3, $4, $5)
           on conflict (academic_year_id, student_id) do update set delta = excluded.delta, reason = excluded.reason, set_by = excluded.set_by`,
          [year, v.student_id, v.delta, v.reason, user.id],
        )
      }
      return this.load(q, year)
    })
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="gradebook.csv"')
  async exportCsv(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const g = await this.get(user, raw)
    return toCsv(summaryTable(g))
  }

  /** Нэгтгэл + үе шат бүрийн үнэлэгчдийн хуудас + статистик. */
  @Get('export.xlsx')
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @Header('Content-Disposition', 'attachment; filename="gradebook.xlsx"')
  async exportXlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const g = await this.get(user, raw)
    const { evaluations } = await this.detail(user, raw)
    const wb = new ExcelJS.Workbook()
    addSheet(wb, 'Нэгтгэл', summaryTable(g))
    for (const m of g.milestones.filter((x) => x.code !== 'review')) {
      const list = (evaluations as { milestone_id: number; title: string; evaluator_name: string; total: number; max_total: number; percent: number }[]).filter((e) => e.milestone_id === m.id)
      addSheet(wb, m.name, [['Сэдэв', 'Үнэлэгч', 'Нийт', 'Макс', 'Хувь'], ...list.map((e) => [e.title, e.evaluator_name, e.total, e.max_total, e.percent])])
    }
    addSheet(wb, 'Статистик', statsTable(g))
    return new StreamableFile(Buffer.from(await wb.xlsx.writeBuffer()))
  }

  /** Сургалтын албаны файл: зөвхөн батлагдсан дүн. shortcut: ерөнхий багана; албаны загвар ирэхэд багануудыг солино. */
  @Get('registrar.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="registrar.csv"')
  async registrarCsv(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    return toCsv(registrarTable(await this.approvedOnly(user, raw)))
  }

  @Get('registrar.xlsx')
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @Header('Content-Disposition', 'attachment; filename="registrar.xlsx"')
  async registrarXlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const wb = new ExcelJS.Workbook()
    addSheet(wb, 'Дүн', registrarTable(await this.approvedOnly(user, raw)))
    return new StreamableFile(Buffer.from(await wb.xlsx.writeBuffer()))
  }

  private async approvedOnly(user: AuthUser, raw: unknown) {
    const g = await this.get(user, raw)
    if (g.year.grade_status !== 'approved') throw badRequest('Сургалтын албаны файлыг дүн эрхлэгч батласны дараа гаргана.')
    return g
  }

  private async transition(user: AuthUser, from: GradeStatus, to: GradeStatus, reason: string | null) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const { rows } = await q.query<{ grade_status: GradeStatus }>(`select grade_status from academic_years where id = $1 for update`, [year])
      if (rows[0].grade_status !== from) {
        const need = { open: 'үнэлгээ орж байгаа', checked: 'тулгагдсан', approved: 'батлагдсан' }[from]
        throw badRequest(`Энэ алхмыг зөвхөн дүн ${need} үед хийнэ.`)
      }
      await q.query(
        `update academic_years
            set grade_status = $1,
                grade_checked_at = case when $1 = 'checked' then now() when $1 = 'open' then null else grade_checked_at end,
                grade_approved_at = case when $1 = 'approved' then now() when $1 = 'open' then null else grade_approved_at end
          where id = $2`,
        [to, year],
      )
      const action = { checked: 'checked', approved: 'approved', open: 'reopened' }[to]
      await q.query(`insert into grade_events (academic_year_id, action, reason, actor_id) values ($1, $2, $3, $4)`, [year, action, reason, user.id])
      if (to === 'approved') {
        const st = await q.query<{ id: number }>(`select pm.student_id as id from project_members pm join projects p on p.id = pm.project_id where p.academic_year_id = $1 and p.status = 'approved'`, [year])
        await notify(q, st.rows.map((r) => r.id), { kind: 'grade', title: 'Дипломын эцсийн дүн батлагдлаа', link: '/my-project' })
      }
      return this.load(q, year)
    })
  }

  private async load(q: Queryable, yearId: number): Promise<Gradebook> {
    return loadGradebook(q, yearId)
  }
}

/** Нэгтгэсэн дүн (v_milestone_scores → v_student_grades); эцсийн тайлангийн Excel ч үүнийг ашиглана. */
export async function loadGradebook(q: Queryable, yearId: number): Promise<Gradebook> {
  {
    const y = await q.query<Year>(
      `select id, name, semester, grade_status, grade_checked_at, grade_approved_at, pass_pct, delta_max, divergence_pct from academic_years where id = $1`,
      [yearId],
    )
    const ms = await q.query<MilestoneCol>(
      `select id, code, name, max_score from milestones where academic_year_id = $1 order by sort_order`,
      [yearId],
    )
    const rows = await q.query<Row>(
      `select g.student_id, u.full_name, u.student_code, p.id as project_id, t.title, a.full_name as advisor_name,
              coalesce((select json_agg(json_build_object('milestone_id', s.milestone_id, 'points', s.points, 'evaluator_count', s.evaluator_count,
                                                          'spread_pct', s.spread_pct) order by s.sort_order)
                          from v_milestone_scores s where s.project_id = p.id), '[]') as scores,
              g.total_points, g.missing_count, g.delta, g.delta_reason, g.postponed, g.final_points, g.letter
         from v_student_grades g
         join users u on u.id = g.student_id
         join projects p on p.id = g.project_id
         join topics t on t.id = p.topic_id
         left join users a on a.id = p.advisor_id
        where g.academic_year_id = $1
        order by u.full_name`,
      [yearId],
    )
    return { year: y.rows[0], milestones: ms.rows, rows: rows.rows }
  }
}

export function summaryTable(g: Gradebook): unknown[][] {
  const header = ['Код', 'Оюутан', 'Сэдэв', 'Ментор багш', ...g.milestones.map((m) => `${m.name} (${m.max_score})`), 'Нийт', 'Δ', 'Эцсийн оноо', 'Үсэг', 'Тайлбар']
  return [
    header,
    ...g.rows.map((r) => [
      r.student_code,
      r.full_name,
      r.title,
      r.advisor_name,
      ...g.milestones.map((m) => r.scores.find((s) => s.milestone_id === m.id)?.points ?? null),
      r.total_points,
      r.delta || null,
      r.final_points,
      r.letter,
      gradeNote(r),
    ]),
  ]
}

export function progressTable(g: Gradebook): unknown[][] {
  const ms = g.milestones.filter((m) => m.code !== 'final_defense')
  const max = ms.reduce((a, m) => a + Number(m.max_score), 0)
  return [
    ['Код', 'Оюутан', 'Сэдэв', 'Ментор багш', ...ms.map((m) => `${m.name} (${m.max_score})`), `Нийт (${max})`],
    ...g.rows.map((r) => {
      const pts = ms.map((m) => r.scores.find((s) => s.milestone_id === m.id)?.points ?? null)
      return [r.student_code, r.full_name, r.title, r.advisor_name, ...pts, Math.round(pts.reduce<number>((a, p) => a + Number(p ?? 0), 0) * 100) / 100]
    }),
  ]
}

function registrarTable(g: Gradebook): unknown[][] {
  return [['Оюутны код', 'Овог нэр', 'Дипломын сэдэв', 'Эцсийн оноо', 'Үсгэн үнэлгээ', 'Тайлбар'], ...g.rows.map((r) => [r.student_code, r.full_name, r.title, r.final_points, r.letter, gradeNote(r)])]
}

export function statsTable(g: Gradebook): unknown[][] {
  const finals = g.rows.map((r) => r.final_points).filter((v): v is number => v !== null)
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null)
  const letters = new Map<string, number>()
  for (const r of g.rows) if (r.letter) letters.set(r.letter, (letters.get(r.letter) ?? 0) + 1)
  return [
    ['Үзүүлэлт', 'Утга'],
    ['Оюутан', g.rows.length],
    ['Эцсийн дүнтэй', finals.length],
    ['Хойшилсон', g.rows.filter((r) => r.postponed).length],
    ['Дутуу үе шаттай', g.rows.filter((r) => !r.postponed && r.final_points === null).length],
    ['Дундаж эцсийн оноо', avg(finals)],
    [],
    ['Үсэг', 'Тоо'],
    ...[...letters.entries()],
    [],
    ['Үе шат', 'Дундаж оноо'],
    ...g.milestones.map((m) => [m.name, avg(g.rows.map((r) => r.scores.find((s) => s.milestone_id === m.id)?.points).filter((v): v is number => v != null))]),
  ]
}

function addSheet(wb: ExcelJS.Workbook, name: string, rows: unknown[][]) {
  // Excel хуудасны нэр ≤31 тэмдэгт, : \ / ? * [ ] хориотой
  const ws = wb.addWorksheet(name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31))
  ws.addRows(rows)
  ws.getRow(1).font = { bold: true }
  ws.columns.forEach((c) => (c.width = 18))
}

const round = (v: number) => Math.round(v * 100) / 100

function median(xs: number[]) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : round((s[m - 1] + s[m]) / 2)
}
