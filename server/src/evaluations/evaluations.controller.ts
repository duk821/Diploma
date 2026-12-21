// Үнэлгээ: бүх milestone-д (шүүмжээс бусад) тэнхимийн эрхлэгч, төслийн ментор багш, тухайн milestone-ийн комисс үнэлнэ.
// Оноо = үнэлэгчдийн хувийн дундаж × milestone-ийн дээд оноо (v_milestone_scores).
// Илгээсэн үнэлгээг үнэлэгч засахгүй; нарийн бичиг буцааж нээнэ (trigger ч мөн хамгаална).
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId, projectAccess } from '../common/access.js'
import { parseId, score } from '../common/validation.js'
import { notify } from '../notify/notify.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const EVALUATOR_ROLES = ['head', 'advisor', 'reviewer', 'secretary'] as const

const saveSchema = z.object({
  feedback: z.string().trim().max(4000).default(''),
  scores: z.array(z.object({ criterion_id: z.coerce.number().int().positive(), score, comment: z.string().trim().max(1000).default('') })).max(50),
  submit: z.boolean().default(false),
})

/** Хэрэглэгч энэ төсөл × milestone-ийг үнэлэх эрхтэй эсэх (trigger-тэй ижил дүрэм). */
/** Буцаах шалтгаан: үнэлэгчид мэдэгдэл болон form дээр харагдана. «reopen» хуучин клиентэд шалтгаангүй байж болно. */
export const returnSchema = z.object({ reason: z.string().trim().max(1000).default('') })

const ELIGIBLE = `
  p.status = 'approved' and m.code <> 'review' and m.academic_year_id = p.academic_year_id and (
    $role = 'head'
    or p.advisor_id = $uid
    or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $uid))`
const eligible = (uid: string, role: string) => ELIGIBLE.replaceAll('$uid', uid).replaceAll('$role', role)
/** Тухайн үзлэгт материал илгээсэн төслийг ямар ч багш үнэлж болно (trigger-тэй ижил). Миний ажлын жагсаалтад орохгүй. */
export const OPEN_EVAL = `($role in ('advisor', 'reviewer', 'secretary') and exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id))`

@Controller()
export class EvaluationsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Миний үнэлэх ажлууд (идэвхтэй улирал). */
  @Get('evaluations/tasks')
  @Roles(...EVALUATOR_ROLES)
  async tasks(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `select p.id as project_id, t.title, m.id as milestone_id, m.name as milestone_name, m.code, m.sort_order, m.due_date, m.is_open,
                (p.advisor_id = $1) as as_advisor, e.id as evaluation_id, coalesce(e.status::text, 'none') as status,
                coalesce((select string_agg(u.full_name, ', ' order by pm.is_leader desc) from project_members pm join users u on u.id = pm.student_id
                           where pm.project_id = p.id), '') as members
           from projects p
           join topics t on t.id = p.topic_id
           join milestones m on m.academic_year_id = p.academic_year_id
           left join evaluations e on e.project_id = p.id and e.milestone_id = m.id and e.evaluator_id = $1
          where p.academic_year_id = $3 and ${eligible('$1', '$2')}
          order by m.sort_order, t.title`,
        [user.id, user.role, await activeYearId(q)],
      ),
    )
    return { tasks: rows }
  }

  /** Үнэлгээний form: төслийн төрлийн шалгуур, рубрик, миний одоогийн оноо. */
  @Get('projects/:pid/milestones/:mid/evaluation')
  @Roles(...EVALUATOR_ROLES)
  async form(@CurrentUser() user: AuthUser, @Param('pid') rawP: string, @Param('mid') rawM: string) {
    const pid = parseId(rawP)
    const mid = parseId(rawM)
    return asUser(this.db, user, (q) => this.loadForm(q, user, pid, mid))
  }

  @Put('projects/:pid/milestones/:mid/evaluation')
  @Roles(...EVALUATOR_ROLES)
  async save(@CurrentUser() user: AuthUser, @Param('pid') rawP: string, @Param('mid') rawM: string, @Body() body: unknown) {
    const pid = parseId(rawP)
    const mid = parseId(rawM)
    const v = saveSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const form = await this.loadForm(q, user, pid, mid)
      if (form.evaluation?.status === 'submitted') throw forbidden('Илгээсэн үнэлгээг засах бол нарийн бичигт хандана уу.')
      if (!form.milestone.is_open) throw forbidden('Энэ үзлэг хаагдсан.')
      const allowed = new Set(form.criteria.map((c) => c.id))
      const bad = v.scores.find((s) => !allowed.has(s.criterion_id))
      if (bad) throw badRequest('Шалгуур энэ үнэлгээнд хамаарахгүй.', { [`scores.${bad.criterion_id}`]: 'Буруу шалгуур' })
      const e = await q.query<{ id: number }>(
        `insert into evaluations (project_id, milestone_id, evaluator_id, feedback) values ($1, $2, $3, $4)
         on conflict (project_id, milestone_id, evaluator_id) do update set feedback = excluded.feedback returning id`,
        [pid, mid, user.id, v.feedback],
      )
      const eid = e.rows[0].id
      for (const s of v.scores) {
        // Дээд онооноос хэтрэхийг trigger шалгана (монгол мессежтэй).
        await q.query(
          `insert into evaluation_scores (evaluation_id, criterion_id, score, comment) values ($1, $2, $3, $4)
           on conflict (evaluation_id, criterion_id) do update set score = excluded.score, comment = excluded.comment`,
          [eid, s.criterion_id, s.score, s.comment],
        )
      }
      if (v.submit) {
        if (!v.feedback) throw badRequest('Илгээхийн өмнө санал, зөвлөмжөө бичнэ үү.', { feedback: 'Санал, зөвлөмжөө бичнэ үү.' })
        await q.query(`update evaluations set status = 'submitted', return_reason = null where id = $1`, [eid]) // бүх шалгуурт оноо өгснийг trigger шалгана
      }
      return this.loadForm(q, user, pid, mid)
    })
  }

  /** Төслийн үнэлгээнүүд: эрхлэгч/нарийн бичиг/ментор багш бүгдийг; гишүүн, комисс, шүүмжлэгч зөвхөн илгээснийг. */
  @Get('projects/:pid/evaluations')
  async listForProject(@CurrentUser() user: AuthUser, @Param('pid') rawP: string) {
    const pid = parseId(rawP)
    const { rows } = await asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, pid)
      const all = a.isStaff || a.isAdvisor
      return q.query(
        `select e.id, e.milestone_id, m.name as milestone_name, m.sort_order, e.status, e.feedback, e.submitted_at,
                u.full_name as evaluator_name, et.total, et.max_total,
                coalesce((select json_agg(json_build_object('criterion_id', s.criterion_id, 'name', c.name, 'score', s.score, 'max_score', c.max_score, 'comment', s.comment)
                                          order by c.sort_order)
                            from evaluation_scores s join criteria c on c.id = s.criterion_id where s.evaluation_id = e.id), '[]') as scores
           from evaluations e
           join milestones m on m.id = e.milestone_id
           join users u on u.id = e.evaluator_id
           left join v_evaluator_totals et on et.evaluation_id = e.id
          where e.project_id = $1 ${all ? '' : `and e.status = 'submitted'`}
          order by m.sort_order, u.full_name`,
        [pid],
      )
    })
    return { evaluations: rows }
  }

  /** Илгээсэн үнэлгээг буцааж нээнэ (#7). Шалтгаан өгвөл үнэлэгчид мэдэгдэнэ. */
  @Post(['evaluations/:id/reopen', 'evaluations/:id/return'])
  @Roles('secretary')
  @HttpCode(200)
  async reopen(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const { reason } = returnSchema.parse(body ?? {})
    const { rows } = await asUser(this.db, user, async (q) => {
      const r = await q.query<{ id: number; status: string; evaluator_id: number; project_id: number; milestone_id: number; milestone_name: string }>(
        `update evaluations e set status = 'draft', submitted_at = null, return_reason = nullif($2, '')
           from milestones m where e.id = $1 and m.id = e.milestone_id
         returning e.id, e.status, e.evaluator_id, e.project_id, e.milestone_id, m.name as milestone_name`,
        [parseId(raw), reason],
      )
      const e = r.rows[0]
      if (e) {
        await notify(q, [e.evaluator_id], {
          kind: 'reminder',
          title: `${e.milestone_name}: таны үнэлгээг буцаалаа`,
          body: reason || 'Нарийн бичиг засварлуулахаар нээлээ.',
          link: `/evaluations/${e.project_id}/${e.milestone_id}`,
        })
      }
      return r
    })
    if (!rows[0]) throw notFound('Үнэлгээ олдсонгүй.')
    return { evaluation: { id: rows[0].id, status: rows[0].status } }
  }

  private async loadForm(q: Queryable, user: AuthUser, pid: number, mid: number) {
    const ctx = await q.query<{ title: string; thesis_type: string; milestone: { id: number; name: string; code: string; max_score: number; is_open: boolean }; ok: boolean }>(
      `select t.title, t.thesis_type, json_build_object('id', m.id, 'name', m.name, 'code', m.code, 'max_score', m.max_score, 'is_open', m.is_open) as milestone,
              (${eligible('$3', '$4')} or (p.status = 'approved' and m.code <> 'review' and ${OPEN_EVAL.replaceAll('$role', '$4')})) as ok
         from projects p join topics t on t.id = p.topic_id, milestones m
        where p.id = $1 and m.id = $2`,
      [pid, mid, user.id, user.role],
    )
    const c = ctx.rows[0]
    if (!c) throw notFound('Төсөл эсвэл milestone олдсонгүй.')
    if (!c.ok) throw forbidden('Та энэ төслийг энэ үзлэгт үнэлэх эрхгүй.')
    const [criteria, evaluation] = await Promise.all([
      q.query<{ id: number }>(
        `select c.id, c.name, c.max_score, c.sort_order,
                coalesce((select json_agg(r order by r.max_score desc) from rubric_levels r where r.criterion_id = c.id), '[]') as rubric
           from criteria c where c.milestone_id = $1 and c.thesis_type = criteria_type($1, $2::text) order by c.sort_order`,
        [mid, c.thesis_type],
      ),
      q.query<{ id: number; status: string }>(
        `select e.id, e.status, e.feedback, e.submitted_at, e.return_reason,
                coalesce((select json_agg(json_build_object('criterion_id', s.criterion_id, 'score', s.score, 'comment', s.comment))
                            from evaluation_scores s where s.evaluation_id = e.id), '[]') as scores
           from evaluations e where e.project_id = $1 and e.milestone_id = $2 and e.evaluator_id = $3`,
        [pid, mid, user.id],
      ),
    ])
    return { project_title: c.title, milestone: c.milestone, criteria: criteria.rows, evaluation: evaluation.rows[0] ?? null }
  }
}
