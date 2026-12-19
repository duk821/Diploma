// Онооны нэгтгэл (эрхлэгч, нарийн бичиг): батлагдсан төсөл бүрийн milestone-ийн оноо, нийт, дутуу.
import { Controller, Get, Header, Inject, Query, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { activeYearId } from '../common/access.js'
import { toCsv } from '../common/csv.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { criteriaFor } from '../reviews/review-sheet.js'
import { attachment } from '../common/docx.js'
import { rubricWorkbook } from './rubric-xlsx.js'

const query = z.object({ year_id: z.coerce.number().int().positive().optional() })
const scopeQuery = z.object({ scope: z.enum(['semester', 'year', '3y']).default('semester') })

export interface RubricRow {
  source: 'evaluation' | 'review'
  stage: string
  criterion: string
  year: string
  semester: number
  avg_pct: number
  n: number
}

/** Шүүмжийн шалгуурын хувиудыг (reviews.criteria) шалгуурын нэрээр нэгтгэнэ. */
export function aggregateReviews(rows: { thesis_type: string; criteria: (number | null)[]; year: string; semester: number }[]): RubricRow[] {
  const acc = new Map<string, RubricRow & { sum: number }>()
  for (const r of rows) {
    const names = criteriaFor(r.thesis_type)
    r.criteria.forEach((v, i) => {
      if (v == null || !names[i]) return
      const key = `${names[i]}|${r.year}|${r.semester}`
      const a = acc.get(key) ?? { source: 'review', stage: 'Шүүмж', criterion: names[i], year: r.year, semester: r.semester, avg_pct: 0, n: 0, sum: 0 }
      a.sum += Number(v)
      a.n += 1
      acc.set(key, a)
    })
  }
  return [...acc.values()].map(({ sum, ...a }) => ({ ...a, avg_pct: Math.round((sum / a.n) * 10) / 10 }))
}

interface Row {
  project_id: number
  title: string
  thesis_type_name: string
  advisor_name: string | null
  members: string
  scores: { code: string; name: string; max_score: number; points: number | null }[]
  total_points: number
  max_points: number
  missing_count: number
}

@Controller('reports')
@Roles('head', 'secretary')
export class ReportsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('scores')
  async scores(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    return { rows: await this.load(user, raw) }
  }

  @Get('scores.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="scores.csv"')
  async csv(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const rows = await this.load(user, raw)
    const milestones = rows[0]?.scores ?? []
    const header = ['Сэдэв', 'Төрөл', 'Оюутан', 'Ментор багш', ...milestones.map((m) => `${m.name} (${m.max_score})`), 'Нийт', 'Дутуу']
    const lines = rows.map((r) => [r.title, r.thesis_type_name, r.members, r.advisor_name, ...r.scores.map((s) => s.points), r.total_points, r.missing_count])
    return toCsv([header, ...lines])
  }

  /**
   * Рубрикийн шинжилгээ: шалгуур бүрээр оюутнуудын авсан онооны дундаж хувь (UX/UI, системийн шинжилгээ, тийм/үгүй шаардлага…).
   * scope: semester = идэвхтэй улирал, year = тухайн хичээлийн жилийн 2 улирал, 3y = сүүлийн 3 хичээлийн жил.
   */
  @Get('rubric')
  async rubric(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const { scope } = scopeQuery.parse(raw)
    return asUser(this.db, user, async (q) => ({ scope, rows: await loadRubric(q, scope) }))
  }

  /** СҮД-ийн шинжилгээний Excel самбар: KPI, хүчтэй/сайжруулах шалгуур, шалгуур бүрээр (data bar), түүхий өгөгдөл. */
  @Get('rubric.xlsx')
  async rubricXlsx(@CurrentUser() user: AuthUser, @Query() raw: unknown, @Res({ passthrough: true }) res: Response) {
    const { scope } = scopeQuery.parse(raw)
    return asUser(this.db, user, async (q) => {
      const year = await q.query<{ name: string; semester: number }>(`select name, semester from academic_years where id = $1`, [await activeYearId(q)])
      const buffer = await rubricWorkbook(await loadRubric(q, scope), scope, year.rows[0])
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', attachment(`СҮД-ийн шинжилгээ ${year.rows[0]?.name ?? ''}.xlsx`, 'sud.xlsx'))
      return new StreamableFile(buffer)
    })
  }

  /**
   * Эрхлэгчийн самбар (идэвхтэй улирал): чиглэлийн тархалт, оюутны сонирхлын түлхүүр үг, үе шат бүрийн дундаж гүйцэтгэл (%),
   * үсгэн дүнгийн тархалт. Шалгуурын сайн/сул тал → /reports/rubric, багш нар → /reports/teachers, НБ → /reports/secretary.
   */
  @Get('overview')
  async overview(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const [types, interests, stages, letters] = await Promise.all([
        q.query<{ name: string; n: number }>(
          `select tt.name, count(p.id)::int as n
             from thesis_types tt
             left join topics t on t.thesis_type = tt.code and t.academic_year_id = $1
             left join projects p on p.topic_id = t.id and p.status in ('submitted', 'approved')
            group by tt.name order by n desc, tt.name`,
          [year],
        ),
        q.query<{ interests: string }>(`select interests from registrations where academic_year_id = $1 and btrim(interests) <> ''`, [year]),
        q.query<{ name: string; pct: number | null; n: number }>(
          `select s.name, round(avg(s.points / s.max_score * 100), 1)::float as pct, count(s.points)::int as n
             from v_milestone_scores s join projects p on p.id = s.project_id
            where p.academic_year_id = $1 and p.status = 'approved'
            group by s.name, s.sort_order order by s.sort_order`,
          [year],
        ),
        q.query<{ letter: string; n: number }>(`select letter, count(*)::int as n from v_student_grades where academic_year_id = $1 and letter is not null group by letter`, [year]),
      ])
      // Хамрагдалт: бүртгүүлсэн → сэдэв сонгосон (хүсэлттэй) → батлагдсан; цуцалсан = устгагдсан батлагдсан төсөл (audit)
      const f = await q.query<{ registered: number; selected: number; approved: number; cancelled: number }>(
        // Бүртгэлгүй ч төсөлтэй (импортоор орсон) оюутныг ч бүртгүүлсэнд тооцно
        `select (select count(*)::int from (select student_id from registrations where academic_year_id = $1
                  union select m.student_id from project_members m join projects p on p.id = m.project_id where p.academic_year_id = $1) s) as registered,
                (select count(distinct m.student_id)::int from project_members m join projects p on p.id = m.project_id
                  where p.academic_year_id = $1 and p.status in ('submitted', 'revision_requested', 'approved')) as selected,
                (select count(distinct m.student_id)::int from project_members m join projects p on p.id = m.project_id
                  where p.academic_year_id = $1 and p.status = 'approved') as approved,
                (select count(*)::int from audit_log where table_name = 'projects' and action = 'DELETE'
                  and (old_data ->> 'academic_year_id')::bigint = $1 and old_data ->> 'status' = 'approved') as cancelled`,
        [year],
      )
      return { types: types.rows, interests: topInterests(interests.rows.map((r) => r.interests)), stages: stages.rows, letters: letters.rows, funnel: f.rows[0] }
    })
  }

  /**
   * Багш нарын үнэлгээний самбар (идэвхтэй улирал): үнэлэгч бүрийн илгээсэн/ноорог тоо, дундаж түвшин (0–4),
   * зөрүү = тухайн төсөл×үе шатын бусад үнэлэгчийн дундажаас хэр өндөр/нам өгдөг (+ зөөлөн, − хатуу), үе шат бүрийн дундаж.
   */
  @Get('teachers')
  async teachers(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const ms = await q.query<{ id: number; name: string }>(`select id, name from milestones where academic_year_id = $1 and code <> 'review' order by sort_order`, [year])
      const { rows } = await q.query<{ evaluator_id: number; full_name: string; role: string; milestone_id: number; submitted: number; drafts: number; level: number | null; bias: number | null }>(
        `with et as (
           select t.evaluator_id, t.milestone_id, t.project_id, t.total / t.max_total as r
             from v_evaluator_totals t join milestones m on m.id = t.milestone_id
            where m.academic_year_id = $1 and t.max_total > 0),
         mean as (select project_id, milestone_id, avg(r) as mr, count(*) as n from et group by project_id, milestone_id)
         select e.evaluator_id, u.full_name, u.role::text as role, e.milestone_id,
                count(*) filter (where e.status = 'submitted')::int as submitted,
                count(*) filter (where e.status = 'draft')::int as drafts,
                round(avg(et.r) * 4, 2)::float as level,
                round(avg(et.r - mean.mr) filter (where mean.n > 1) * 4, 2)::float as bias
           from evaluations e
           join milestones m on m.id = e.milestone_id and m.academic_year_id = $1
           join users u on u.id = e.evaluator_id
           left join et on et.evaluator_id = e.evaluator_id and et.project_id = e.project_id and et.milestone_id = e.milestone_id
           left join mean on mean.project_id = e.project_id and mean.milestone_id = e.milestone_id
          group by e.evaluator_id, u.full_name, u.role, e.milestone_id`,
        [year],
      )
      // Үнэлэгч бүрээр нэгтгэнэ (дундажийг илгээсэн тоогоор жигнэнэ)
      const by = new Map<number, { user_id: number; full_name: string; role: string; submitted: number; drafts: number; level: number | null; bias: number | null; stages: Record<number, number | null>; _l: number; _b: number; _bn: number }>()
      for (const r of rows) {
        const t = by.get(r.evaluator_id) ?? { user_id: r.evaluator_id, full_name: r.full_name, role: r.role, submitted: 0, drafts: 0, level: null, bias: null, stages: {}, _l: 0, _b: 0, _bn: 0 }
        t.submitted += r.submitted
        t.drafts += r.drafts
        t.stages[r.milestone_id] = r.level
        if (r.level != null) t._l += r.level * r.submitted
        if (r.bias != null) (t._b += r.bias * r.submitted), (t._bn += r.submitted)
        by.set(r.evaluator_id, t)
      }
      const r2 = (v: number) => Math.round(v * 100) / 100
      const teachers = [...by.values()]
        .map(({ _l, _b, _bn, ...t }) => ({ ...t, level: t.submitted ? r2(_l / t.submitted) : null, bias: _bn ? r2(_b / _bn) : null }))
        .sort((a, b) => b.submitted - a.submitted || a.full_name.localeCompare(b.full_name))
      return { milestones: ms.rows, teachers }
    })
  }

  /** Нарийн бичгийн ажлын хяналт (эрхлэгч): идэвхтэй улирлын хийгдэх ажлын явц + сүүлийн үйлдлүүд. */
  @Get('secretary')
  @Roles('head')
  async secretary(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const y = (await q.query<{ secretary: string | null; secretary_id: number | null; grade_status: string; projects: number; reviews: number; reviews_done: number; report: boolean }>(
        `select s.full_name as secretary, y.secretary_id, y.grade_status,
                (select count(*)::int from projects p where p.academic_year_id = y.id and p.status = 'approved') as projects,
                (select count(*)::int from reviews r join projects p on p.id = r.project_id where p.academic_year_id = y.id) as reviews,
                (select count(*)::int from reviews r join projects p on p.id = r.project_id where p.academic_year_id = y.id and r.status = 'submitted') as reviews_done,
                exists (select 1 from final_reports f where f.academic_year_id = y.id and f.prepared_by is not null) as report
           from academic_years y left join users s on s.id = y.secretary_id where y.id = $1`,
        [year],
      )).rows[0]
      const milestones = await q.query(
        `select m.id, m.name, m.due_date, m.room, m.is_open,
                (select count(*)::int from committee_members c where c.milestone_id = m.id) as committee,
                (select count(*)::int from schedule_slots s where s.milestone_id = m.id) as scheduled,
                (select count(*)::int from criteria c where c.milestone_id = m.id) as criteria
           from milestones m where m.academic_year_id = $1 order by m.sort_order`,
        [year],
      )
      const activity = await q.query(
        `select a.id, u.full_name as actor, a.table_name, a.action, a.created_at
           from audit_log a join users u on u.id = a.actor_id
          where u.role = 'secretary' or u.id = $1
          order by a.created_at desc limit 40`,
        [y.secretary_id ?? 0],
      )
      return { ...y, milestones: milestones.rows, activity: activity.rows }
    })
  }

  private async load(user: AuthUser, raw: unknown): Promise<Row[]> {
    const f = query.parse(raw)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query<Row>(
        `select p.id as project_id, t.title, tt.name as thesis_type_name, a.full_name as advisor_name,
                coalesce((select string_agg(u.full_name || ' (' || u.student_code || ')', ', ' order by m.is_leader desc)
                            from project_members m join users u on u.id = m.student_id where m.project_id = p.id), '') as members,
                (select json_agg(json_build_object('code', s.code, 'name', s.name, 'max_score', s.max_score, 'points', s.points) order by s.sort_order)
                   from v_milestone_scores s where s.project_id = p.id) as scores,
                pt.total_points, pt.max_points, pt.missing_count
           from projects p
           join topics t on t.id = p.topic_id
           join thesis_types tt on tt.code = t.thesis_type
           left join users a on a.id = p.advisor_id
           left join v_project_totals pt on pt.project_id = p.id
          where p.academic_year_id = $1 and p.status = 'approved'
          order by t.title`,
        [f.year_id ?? (await activeYearId(q))],
      ),
    )
    return rows.map((r) => ({ ...r, scores: r.scores ?? [] }))
  }
}

/** Оюутны «Сонирхол» талбараас (таслал, цэг таслал, шинэ мөрөөр тусгаарласан) хамгийн олон давтагдсан 10. */
export function topInterests(texts: string[]): { name: string; n: number }[] {
  const count = new Map<string, { name: string; n: number }>()
  for (const t of texts) {
    // нэг оюутан нэг сэдвийг хоёр бичсэн ч нэг удаа тоологдоно
    const seen = new Set<string>()
    for (const raw of t.split(/[,;\n、/]+/)) {
      const name = raw.trim().replace(/[.\s]+$/, '')
      const key = name.toLowerCase()
      if (name.length < 2 || name.length > 60 || seen.has(key)) continue
      seen.add(key)
      const c = count.get(key) ?? { name, n: 0 }
      c.n++
      count.set(key, c)
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 10)
}

/** Шалгуур бүрийн дундаж хувь (үнэлгээ + шүүмж), хамрах хугацаагаар (улирал / хичээлийн жил / 3 жил). */
export async function loadRubric(q: Queryable, scope: 'semester' | 'year' | '3y'): Promise<RubricRow[]> {
  const active = await activeYearId(q)
  const years = (
    await q.query<{ id: number }>(
      scope === 'semester'
        ? `select id from academic_years where id = $1`
        : scope === 'year'
          ? `select id from academic_years where name = (select name from academic_years where id = $1)`
          : `select id from academic_years where name in (select distinct name from academic_years
               where name <= (select name from academic_years where id = $1) order by name desc limit 3)`,
      [active],
    )
  ).rows.map((r) => Number(r.id))
  const evals = await q.query<RubricRow>(
    `select 'evaluation' as source, m.name as stage, c.name as criterion, y.name as year, y.semester,
            round(avg(es.score / c.max_score * 100), 1)::float as avg_pct, count(*)::int as n
       from evaluation_scores es
       join evaluations e on e.id = es.evaluation_id and e.status = 'submitted'
       join criteria c on c.id = es.criterion_id
       join milestones m on m.id = c.milestone_id
       join academic_years y on y.id = m.academic_year_id
      where y.id = any($1::bigint[])
      group by m.name, m.sort_order, c.name, y.name, y.semester
      order by m.sort_order, c.name`,
    [years],
  )
  const reviews = await q.query<{ thesis_type: string; criteria: (number | null)[]; year: string; semester: number }>(
    `select t.thesis_type, r.criteria, y.name as year, y.semester
       from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id
       join academic_years y on y.id = p.academic_year_id
      where r.status = 'submitted' and y.id = any($1::bigint[])`,
    [years],
  )
  return [...evals.rows, ...aggregateReviews(reviews.rows)]
}
