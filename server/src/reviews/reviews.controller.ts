// Шүүмж: эрхлэгч/нарийн бичиг батлагдсан төсөлд шүүмжлэгч ононо (удирдагч өөрөө биш — trigger),
// шүүмжлэгч бичиж хувиар үнэлнэ. Протокол: зөвхөн нарийн бичиг бичнэ.
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId, projectAccess } from '../common/access.js'
import { isoDate, parseId, text } from '../common/validation.js'
import { notify } from '../notify/notify.js'
import { returnSchema } from '../evaluations/evaluations.controller.js'
import { similarity } from '../catalog/similarity.js'
import type { Queryable } from '../db/database.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const assignSchema = z.object({ reviewer_id: z.coerce.number({ error: 'Шүүмжлэгчээ сонгоно уу.' }).int().positive(), due_date: isoDate.nullable().optional() })
const reviewSchema = z.object({
  significance: z.string().trim().max(4000).default(''),
  analysis: z.string().trim().max(8000).default(''),
  weaknesses: z.string().trim().max(4000).default(''),
  conclusion: z.string().trim().max(4000).default(''),
  score_percent: z.coerce.number().min(0, { error: '0–100 хооронд.' }).max(100, { error: '0–100 хооронд.' }).nullable().optional(),
  submit: z.boolean().default(false),
})
const bulkSchema = z.object({
  assignments: z.array(z.object({ project_id: z.coerce.number().int().positive(), reviewer_id: z.coerce.number().int().positive(), due_date: isoDate.nullable().optional() })).min(1).max(200),
})
const noteSchema = z.object({ milestone_id: z.coerce.number().int().positive(), note: text(8000) })

@Controller()
export class ReviewsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Шүүмжлэгч оноох/солих. Шүүмж бичигдэж эхэлсэн (илгээсэн) бол солихгүй. */
  @Put('projects/:pid/review')
  @Roles('head', 'secretary')
  async assign(@CurrentUser() user: AuthUser, @Param('pid') raw: string, @Body() body: unknown) {
    const pid = parseId(raw)
    const v = assignSchema.parse(body)
    return { review: await asUser(this.db, user, (q) => assignOne(q, user, pid, v.reviewer_id, v.due_date ?? null)) }
  }

  /** Шүүмжлэгчийн санал (#8): батлагдсан төсөл бүрт судалгааны чиглэлийн нийцэл ба ачааллаар 3 нэр дэвшүүлнэ. */
  @Get('reviews/suggestions')
  @Roles('head', 'secretary')
  async suggestions(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const projects = await q.query<{ project_id: number; title: string; topic_text: string; advisor_id: number | null; advisor_name: string | null; member_ids: number[]; current: { reviewer_id: number; full_name: string; status: string; due_date: string | null } | null }>(
        `select p.id as project_id, t.title, concat_ws(' ', t.title, t.title_en, t.problem, t.objective) as topic_text, p.advisor_id, a.full_name as advisor_name,
                coalesce((select json_agg(pm.student_id) from project_members pm where pm.project_id = p.id), '[]') as member_ids,
                (select json_build_object('reviewer_id', r.reviewer_id, 'full_name', u.full_name, 'status', r.status, 'due_date', r.due_date)
                   from reviews r join users u on u.id = r.reviewer_id where r.project_id = p.id) as current
           from projects p join topics t on t.id = p.topic_id left join users a on a.id = p.advisor_id
          where p.academic_year_id = $1 and p.status = 'approved' and not project_postponed(p.id)
          order by t.title`,
        [year],
      )
      const people = await q.query<{ user_id: number; full_name: string; role: string; organization: string | null; profile: string; load: number }>(
        `select u.id as user_id, u.full_name, u.role::text as role, u.organization, concat_ws(' ', u.research, u.courses, u.bio) as profile,
                (select count(*)::int from reviews r join projects p on p.id = r.project_id where r.reviewer_id = u.id and p.academic_year_id = $1) as load
           from users u where u.is_active and u.role in ('reviewer', 'advisor', 'head') order by u.full_name`,
        [year],
      )
      // Санал бүрт ачааллыг нэмж тооцно: нэг хүнд бүх төсөл очихоос сэргийлнэ.
      const load = new Map(people.rows.map((x) => [x.user_id, x.load]))
      const out = projects.rows.map((p) => {
        const ranked = people.rows
          .filter((x) => x.user_id !== p.advisor_id && !p.member_ids.includes(x.user_id))
          .map((x) => ({ user_id: x.user_id, full_name: x.full_name, role: x.role, organization: x.organization, match: x.profile ? similarity(p.topic_text, x.profile) : 0, load: load.get(x.user_id) ?? 0 }))
          // нийцэл → бага ачаалал → тэнцвэл гадны шүүмжлэгч түрүүлнэ
          .sort((a, b) => b.match - a.match || a.load - b.load || Number(b.role === 'reviewer') - Number(a.role === 'reviewer'))
          .slice(0, 3)
        if (!p.current && ranked[0]) load.set(ranked[0].user_id, ranked[0].load + 1)
        return { project_id: p.project_id, title: p.title, advisor_name: p.advisor_name, current: p.current, suggestions: ranked }
      })
      return { projects: out }
    })
  }

  /** Бөөнөөр оноох (#8): нэг транзакц — аль нэг нь буруу бол юу ч хадгалахгүй. */
  @Post('reviews/assign')
  @Roles('head', 'secretary')
  @HttpCode(200)
  async assignMany(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = bulkSchema.parse(body)
    const reviews = await asUser(this.db, user, async (q) => {
      const out = []
      for (const a of v.assignments) out.push(await assignOne(q, user, a.project_id, a.reviewer_id, a.due_date ?? null))
      return out
    })
    return { assigned: reviews.length, reviews }
  }

  @Get('reviews/mine')
  @Roles('reviewer', 'advisor', 'head')
  async mine(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `select r.id, r.project_id, r.status, r.due_date, r.submitted_at, r.score_percent, t.title, tt.name as thesis_type_name,
                coalesce((select string_agg(u.full_name, ', ' order by m.is_leader desc) from project_members m join users u on u.id = m.student_id
                           where m.project_id = r.project_id), '') as members
           from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id join thesis_types tt on tt.code = t.thesis_type
          where r.reviewer_id = $1 and p.academic_year_id = $2 order by r.status, r.due_date nulls last`,
        [user.id, await activeYearId(q)],
      ),
    )
    return { reviews: rows }
  }

  /** Шүүмжийн бүрэн текст: шүүмжлэгч, эрхлэгч, нарийн бичиг, удирдагч; гишүүн зөвхөн илгээсний дараа. */
  @Get('reviews/:id')
  async get(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const { rows } = await asUser(this.db, user, async (q) => {
      const r = await q.query<{ project_id: number; status: string; reviewer_id: number }>(
        `select r.*, u.full_name as reviewer_name, t.title from reviews r join users u on u.id = r.reviewer_id
           join projects p on p.id = r.project_id join topics t on t.id = p.topic_id where r.id = $1`,
        [id],
      )
      if (!r.rows[0]) throw notFound('Шүүмж олдсонгүй.')
      const a = await projectAccess(q, user, r.rows[0].project_id)
      if (!(a.isReviewer || a.isStaff || a.isAdvisor || (a.isMember && r.rows[0].status === 'submitted'))) throw forbidden()
      return r
    })
    return { review: rows[0] }
  }

  @Put('reviews/:id')
  @Roles('reviewer', 'advisor', 'head')
  async write(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = reviewSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const r = await q.query<{ reviewer_id: number; status: string }>(`select reviewer_id, status from reviews where id = $1`, [id])
      if (!r.rows[0]) throw notFound('Шүүмж олдсонгүй.')
      if (r.rows[0].reviewer_id !== user.id) throw forbidden('Танд оноогдоогүй шүүмж.')
      if (r.rows[0].status === 'submitted') throw forbidden('Илгээсэн шүүмжийг засах бол нарийн бичигт хандана уу.')
      if (v.submit && (v.score_percent == null || !v.conclusion)) {
        throw badRequest('Илгээхийн өмнө дүгнэлт, оноогоо бөглөнө үү.', {
          ...(v.score_percent == null ? { score_percent: 'Оноогоо оруулна уу.' } : {}),
          ...(!v.conclusion ? { conclusion: 'Дүгнэлтээ бичнэ үү.' } : {}),
        })
      }
      await q.query(
        `update reviews set significance = $1, analysis = $2, weaknesses = $3, conclusion = $4, score_percent = $5, status = $6,
                return_reason = case when $8 then null else return_reason end where id = $7`,
        [v.significance, v.analysis, v.weaknesses, v.conclusion, v.score_percent ?? null, v.submit ? 'submitted' : 'draft', id, v.submit],
      )
    })
    return this.get(user, raw)
  }

  /** Илгээсэн шүүмжийг буцаана (#7). Шалтгаан өгвөл шүүмжлэгчид мэдэгдэнэ. */
  @Post(['reviews/:id/reopen', 'reviews/:id/return'])
  @Roles('secretary')
  @HttpCode(200)
  async reopen(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const { reason } = returnSchema.parse(body ?? {})
    const { rows } = await asUser(this.db, user, async (q) => {
      const r = await q.query<{ id: number; status: string; reviewer_id: number }>(
        `update reviews set status = 'draft', submitted_at = null, return_reason = nullif($2, '') where id = $1 returning id, status, reviewer_id`,
        [parseId(raw), reason],
      )
      if (r.rows[0]) {
        await notify(q, [r.rows[0].reviewer_id], { kind: 'review', title: 'Таны шүүмжийг буцаалаа', body: reason || 'Нарийн бичиг засварлуулахаар нээлээ.', link: `/reviews/${r.rows[0].id}` })
      }
      return r
    })
    if (!rows[0]) throw notFound('Шүүмж олдсонгүй.')
    return { review: { id: rows[0].id, status: rows[0].status } }
  }

  @Get('projects/:pid/protocol-notes')
  async notes(@CurrentUser() user: AuthUser, @Param('pid') raw: string) {
    const pid = parseId(raw)
    if (user.role === 'student') throw forbidden('Хурлын тэмдэглэлийг багш нар, тэнхим харна.')
    const { rows } = await asUser(this.db, user, async (q) => {
      await projectAccess(q, user, pid)
      return q.query(
        `select n.id, n.milestone_id, m.name as milestone_name, n.note, n.created_at, u.full_name as author_name
           from protocol_notes n join milestones m on m.id = n.milestone_id join users u on u.id = n.author_id
          where n.project_id = $1 order by m.sort_order, n.created_at`,
        [pid],
      )
    })
    return { notes: rows }
  }

  @Post('projects/:pid/protocol-notes')
  async addNote(@CurrentUser() user: AuthUser, @Param('pid') raw: string, @Body() body: unknown) {
    const pid = parseId(raw)
    const v = noteSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const ok = await q.query<{ allowed: boolean }>(
        `select ($3 in ('head', 'secretary') or p.advisor_id = $4
                 or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $4)) as allowed
           from projects p join milestones m on m.academic_year_id = p.academic_year_id where p.id = $1 and m.id = $2`,
        [pid, v.milestone_id, user.role, user.id],
      )
      if (!ok.rows[0]) throw badRequest('Milestone энэ төслийн улиралд хамаарахгүй.')
      if (!ok.rows[0].allowed) throw forbidden('Комиссын гишүүн, удирдагч эсвэл тэнхим тэмдэглэл хөтөлнө.')
      await q.query(`insert into protocol_notes (project_id, milestone_id, author_id, note) values ($1, $2, $3, $4)`, [pid, v.milestone_id, user.id, v.note])
    })
    return this.notes(user, raw)
  }
}

async function assignOne(q: Queryable, user: AuthUser, pid: number, reviewerId: number, due: string | null) {
  const cur = await q.query<{ status: string; reviewer_id: number }>(`select status, reviewer_id from reviews where project_id = $1`, [pid])
  if (cur.rows[0]?.status === 'submitted') throw badRequest('Илгээсэн шүүмжийн шүүмжлэгчийг солихгүй.')
  const { rows } = await q.query(
    `insert into reviews (project_id, reviewer_id, assigned_by, due_date) values ($1, $2, $3, $4)
     on conflict (project_id) do update set reviewer_id = excluded.reviewer_id, assigned_by = excluded.assigned_by, due_date = excluded.due_date
     returning id, project_id, reviewer_id, due_date, status`,
    [pid, reviewerId, user.id, due],
  )
  if (cur.rows[0]?.reviewer_id !== reviewerId) {
    await notify(q, [reviewerId], { kind: 'review', title: 'Танд шүүмж бичих төсөл оноогдлоо', body: due ? `Хугацаа: ${due}` : '', link: '/reviews' })
  }
  return rows[0]
}
