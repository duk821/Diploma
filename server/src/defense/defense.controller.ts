// P8 (logic.docx 4.8–4.10): үзлэгийн timeline ба самбар, илгээлтийн сэтгэгдэл, гадны гишүүний оноо,
// урьдчилсан хамгаалалтын шийдвэр, хавтас/Turnitin, ментор багшийн тодорхойлолт, ажлын төлөвлөгөө, бэлэн байдал.
// Хойшилсон төсөл, өрөөний давхцал, дүнгийн түгжээг DB trigger хамгаална.
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId, projectAccess, type ProjectAccess } from '../common/access.js'
import { parseId, score } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { memberIds, notify } from '../notify/notify.js'
import { MANAGERS } from '../catalog/topics.controller.js'
import { OPEN_EVAL } from '../evaluations/evaluations.controller.js'

// Үзлэгийг хуанлийн өдрөөр (УБ цагаар, R1) хоцорсон эсэхийг тооцно
const LATE = `((s.created_at at time zone 'Asia/Ulaanbaatar')::date > m.due_date)`
/** Самбарт харагдах төсөл: эрхлэгч/НБ бүгд, бусад нь тухайн үзлэгт материал илгээсэн төсөл эсвэл өөрийн комисс. */
const VISIBLE = `($role in ('head', 'secretary') or exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id)
  or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $uid))`
const CAN_EVAL = `($role = 'head' or p.advisor_id = $uid
  or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $uid))`
const sub = (sql: string) => sql.replaceAll('$uid', '$1').replaceAll('$role', '$2')

const commentSchema = z.object({ body: z.string().trim().min(1, { error: 'Сэтгэгдэл бичнэ үү.' }).max(2000) })
export const externalSchema = z.object({
  evaluator_id: z.coerce.number().int().positive(),
  feedback: z.string().trim().max(4000).default(''),
  scores: z.array(z.object({ criterion_id: z.coerce.number().int().positive(), score, comment: z.string().trim().max(1000).default('') })).max(50),
  submit: z.boolean().default(false),
})
const preDefenseSchema = z.object({ result: z.enum(['passed', 'failed'], { error: 'Тэнцсэн эсвэл тэнцээгүй.' }).nullable(), reason: z.string().trim().max(2000).default('') })
const hardcopySchema = z.object({ received: z.boolean() })
const suspendSchema = z
  .object({ suspended: z.boolean(), reason: z.string().trim().max(2000).default('') })
  .refine((v) => !v.suspended || v.reason.length > 0, { path: ['reason'], error: 'Түтгэлзүүлэх шалтгааныг бичнэ үү.' })
const plagiarismSchema = z.object({ pct: z.coerce.number().min(0, { error: '0–100 хооронд.' }).max(100, { error: '0–100 хооронд.' }).nullable() })
const referenceSchema = z.object({ reference: z.string().trim().min(10, { error: 'Хамгийн багадаа 10 тэмдэгт.' }).max(8000) })
const planSchema = z.object({ content: z.string().max(8000).default(''), submit: z.boolean().default(false) })
const planDecisionSchema = z
  .object({ decision: z.enum(['approved', 'returned']), comment: z.string().trim().max(2000).default('') })
  .refine((v) => v.decision === 'approved' || v.comment.length > 0, { path: ['comment'], error: 'Буцаахад тайлбар заавал.' })

interface DefenseRow {
  pre_defense_result: 'passed' | 'failed' | null
  hardcopy_at: string | null
  plagiarism_pct: number | null
  reference_at: string | null
}

@Controller()
export class DefenseController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Үзлэгүүдийн timeline (4.9). Оюутанд өөрийн төслийн явц, багшид самбарын тоо. */
  @Get('assignments')
  async assignments(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      if (user.role === 'student') {
        const pr = await q.query<{ id: number }>(
          `select p.id from projects p join project_members pm on pm.project_id = p.id
            where pm.student_id = $1 and p.academic_year_id = $2 and p.status = 'approved'`,
          [user.id, year],
        )
        const pid = pr.rows[0]?.id ?? null
        const { rows } = await q.query(
          `select m.id, m.code, m.name, m.sort_order, m.max_score, m.start_date, m.due_date, m.is_open,
                  (select count(*)::int from submissions s where s.project_id = $2 and s.milestone_id = m.id) as submissions,
                  (select max(s.created_at) from submissions s where s.project_id = $2 and s.milestone_id = m.id) as last_submitted_at,
                  ms.points, coalesce(ms.evaluator_count, 0) as evaluator_count,
                  $2::bigint is not null and project_stage_locked($2, m.id) as locked
             from milestones m
             left join v_milestone_scores ms on ms.project_id = $2 and ms.milestone_id = m.id
            where m.academic_year_id = $1 and m.code <> 'review'
            order by m.sort_order`,
          [year, pid],
        )
        return { view: 'student', project_id: pid, milestones: rows }
      }
      const { rows } = await q.query(
        `select m.id, m.code, m.name, m.sort_order, m.max_score, m.start_date, m.due_date, m.is_open,
                count(p.id) filter (where ${sub(VISIBLE)})::int as projects,
                count(p.id) filter (where ${sub(VISIBLE)} and exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id))::int as submitted,
                count(p.id) filter (where ${sub(CAN_EVAL)})::int as my_total,
                count(p.id) filter (where ${sub(CAN_EVAL)} and exists (select 1 from evaluations e where e.project_id = p.id and e.milestone_id = m.id
                                                                       and e.evaluator_id = $1 and e.status = 'submitted'))::int as my_done
           from milestones m
           left join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
          where m.academic_year_id = $3 and m.code <> 'review'
          group by m.id
          order by m.sort_order`,
        [user.id, user.role, year],
      )
      return { view: 'staff', project_id: null, milestones: rows }
    })
  }

  /** Үзлэгийн самбар: харагдах төсөл бүрийн сүүлийн илгээлт, миний үнэлгээ, оноо. */
  @Get('milestones/:id/board')
  @Roles('head', 'secretary', 'advisor', 'reviewer')
  async board(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const m = await q.query(`select id, code, name, max_score, due_date, is_open from milestones where id = $1`, [id])
      if (!m.rows[0]) throw notFound('Үзлэг олдсонгүй.')
      const { rows } = await q.query(
        `select p.id as project_id, t.title, (p.advisor_id = $1) as as_advisor, (select a.full_name from users a where a.id = p.advisor_id) as advisor_name, (${sub(CAN_EVAL)} or ${sub(OPEN_EVAL)}) and not project_stage_locked(p.id, m.id) as can_evaluate,
                project_stage_locked(p.id, m.id) as locked,
                coalesce((select string_agg(u.full_name, ', ' order by pm.is_leader desc) from project_members pm join users u on u.id = pm.student_id
                           where pm.project_id = p.id), '') as members,
                (select json_build_object('id', s.id, 'version', s.version, 'created_at', s.created_at, 'late', ${LATE})
                   from submissions s where s.project_id = p.id and s.milestone_id = m.id order by s.version desc limit 1) as submission,
                coalesce((select e.status::text from evaluations e where e.project_id = p.id and e.milestone_id = m.id and e.evaluator_id = $1), 'none') as my_status,
                ms.points, coalesce(ms.evaluator_count, 0) as evaluator_count, project_postponed(p.id) as postponed
           from milestones m
           join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
           join topics t on t.id = p.topic_id
           left join v_milestone_scores ms on ms.project_id = p.id and ms.milestone_id = m.id
          where m.id = $3 and ${sub(VISIBLE)}
          order by t.title`,
        [user.id, user.role, id],
      )
      return { milestone: m.rows[0], rows }
    })
  }

  @Get('submissions/:id/comments')
  async comments(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      await this.submissionAccess(q, user, id)
      return this.loadComments(q, id)
    })
  }

  @Post('submissions/:id/comments')
  async addComment(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = commentSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const a = await this.submissionAccess(q, user, id)
      await q.query(`insert into submission_comments (submission_id, author_id, body) values ($1, $2, $3)`, [id, user.id, v.body])
      const n = { kind: 'comment' as const, title: `${user.full_name} материалд сэтгэгдэл бичлээ`, body: v.body.slice(0, 200) }
      await notify(q, (await memberIds(q, a.project.id)).filter((x) => x !== user.id), { ...n, link: '/evaluations' })
      if (a.project.advisor_id !== user.id) await notify(q, [a.project.advisor_id], { ...n, link: `/projects/${a.project.id}` })
      return this.loadComments(q, id)
    })
  }

  /** Гадны комиссын гишүүд (нэвтрэхгүй) ба тэдний нэрийн өмнөөс нарийн бичгийн оруулсан үнэлгээ. */
  @Get('projects/:pid/milestones/:mid/external')
  @Roles('secretary')
  async external(@CurrentUser() user: AuthUser, @Param('pid') rawP: string, @Param('mid') rawM: string) {
    return asUser(this.db, user, (q) => this.loadExternal(q, parseId(rawP), parseId(rawM)))
  }

  @Put('projects/:pid/milestones/:mid/external')
  @Roles('secretary')
  async saveExternal(@CurrentUser() user: AuthUser, @Param('pid') rawP: string, @Param('mid') rawM: string, @Body() body: unknown) {
    const pid = parseId(rawP)
    const mid = parseId(rawM)
    const v = externalSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const ext = await this.loadExternal(q, pid, mid)
      const member = ext.members.find((x) => x.user_id === v.evaluator_id)
      if (!member) throw badRequest('Энэ хүн тухайн үзлэгийн гадны комиссын гишүүн биш.')
      if (member.evaluation?.status === 'submitted') throw forbidden('Илгээсэн үнэлгээг засах бол эхлээд «Буцааж нээх».')
      await writeEvaluation(q, pid, mid, ext.criteria, v)
      return this.loadExternal(q, pid, mid)
    })
  }

  /** Хамгаалалтын бэлтгэл: шийдвэр, санал, төлөвлөгөө, бэлэн байдал. */
  @Get('projects/:id/defense')
  async defense(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      return this.loadDefense(q, a)
    })
  }

  @Post('projects/:id/pre-defense')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async preDefense(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = preDefenseSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const a = await this.approved(q, user, id)
      if (v.result === null) {
        // Шийдвэрийг цуцална (санал руу буцна)
        await q.query(`update project_defense set pre_defense_result = null, pre_defense_reason = null, pre_defense_by = $2, pre_defense_at = null where project_id = $1`, [id, user.id])
        return this.loadDefense(q, a)
      }
      if (v.result === 'failed' && !v.reason) throw badRequest('Тэнцээгүй бол шалтгааныг бичнэ.', { reason: 'Шалтгаан бичнэ үү.' })
      const { suggestion } = await this.loadDefense(q, a)
      if (suggestion.result !== null && v.result !== suggestion.result && !v.reason) {
        throw badRequest('Системийн саналаас өөр шийдвэрт тайлбар заавал.', { reason: 'Тайлбар бичнэ үү.' })
      }
      await q.query(
        `insert into project_defense (project_id, pre_defense_result, pre_defense_reason, pre_defense_by, pre_defense_at) values ($1, $2, $3, $4, now())
         on conflict (project_id) do update set pre_defense_result = excluded.pre_defense_result, pre_defense_reason = excluded.pre_defense_reason,
           pre_defense_by = excluded.pre_defense_by, pre_defense_at = now()`,
        [id, v.result, v.reason || null, user.id],
      )
      const to = [...(await memberIds(q, id)), ...(a.project.advisor_id ? [a.project.advisor_id] : [])]
      await notify(q, to, {
        kind: 'pre_defense',
        title: v.result === 'passed' ? 'Урьдчилсан хамгаалалтад тэнцлээ' : 'Урьдчилсан хамгаалалтад тэнцээгүй тул төгсөлт хойшиллоо',
        body: v.reason || undefined,
        link: `/projects/${id}`,
      })
      // Хойшилсон төслийн эцсийн хамгаалалтын товыг цуцална (дахин товлохыг trigger хориглоно)
      if (v.result === 'failed') {
        await q.query(`delete from schedule_slots s using milestones m where s.milestone_id = m.id and m.code = 'final_defense' and s.project_id = $1`, [id])
      }
      return this.loadDefense(q, a)
    })
  }

  /** Үзлэгт багш нар зөвлөлдөж шаардлага хангаагүй гэж үзвэл тэнхим төслийг түтгэлзүүлнэ (буцааж сэргээж болно). */
  @Post('projects/:id/suspend')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async suspend(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = suspendSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const a = await this.approved(q, user, id)
      await q.query(`insert into project_defense (project_id) values ($1) on conflict (project_id) do nothing`, [id])
      await q.query(`update project_defense set suspended_at = case when $2 then now() end, suspended_by = $3, suspended_reason = $4 where project_id = $1`, [
        id,
        v.suspended,
        user.id,
        v.suspended ? v.reason : null,
      ])
      // Түтгэлзсэн төслийн цаашдын товыг цуцална
      if (v.suspended) await q.query(`delete from schedule_slots where project_id = $1 and starts_at > now()`, [id])
      const to = [...(await memberIds(q, id)), ...(a.project.advisor_id ? [a.project.advisor_id] : [])]
      await notify(q, to, {
        kind: 'pre_defense',
        title: v.suspended ? 'Дипломын төсөл түтгэлзлээ' : 'Дипломын төслийн түтгэлзүүлэлт цуцлагдлаа',
        body: v.suspended ? v.reason : undefined,
        link: `/projects/${id}`,
      })
      return this.loadDefense(q, a)
    })
  }

  @Post('projects/:id/hardcopy')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async hardcopy(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { received } = hardcopySchema.parse(body)
    return this.upsert(user, id, `hardcopy_at = $2, hardcopy_by = $3`, [received ? new Date().toISOString() : null, received ? user.id : null])
  }

  @Post('projects/:id/plagiarism')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async plagiarism(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { pct } = plagiarismSchema.parse(body)
    return this.upsert(user, id, `plagiarism_pct = $2, plagiarism_by = $3, plagiarism_at = case when $2::numeric is null then null else now() end`, [pct, pct === null ? null : user.id])
  }

  @Put('projects/:id/reference')
  async reference(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { reference } = referenceSchema.parse(body)
    return this.upsert(user, id, `reference = $2, reference_at = now()`, [reference], (a) => {
      if (!a.isAdvisor) throw forbidden('Тодорхойлолтыг зөвхөн төслийн ментор багш бичнэ.')
    })
  }

  @Put('projects/:id/plan')
  async savePlan(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = planSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const a = await this.approved(q, user, id)
      if (!a.isMember) throw forbidden('Ажлын төлөвлөгөөг төслийн гишүүн бөглөнө.')
      const cur = await q.query<{ status: string }>(`select status from project_plans where project_id = $1`, [id])
      const st = cur.rows[0]?.status ?? 'draft'
      if (st === 'submitted' || st === 'approved') throw forbidden(st === 'approved' ? 'Төлөвлөгөө батлагдсан.' : 'Ментор багш хянаж байна; буцаасны дараа засна.')
      if (v.submit && v.content.trim().length < 20) throw badRequest('Төлөвлөгөө хамгийн багадаа 20 тэмдэгт.', { content: 'Хамгийн багадаа 20 тэмдэгт.' })
      await q.query(
        `insert into project_plans (project_id, content, status) values ($1, $2, $3)
         on conflict (project_id) do update set content = excluded.content, status = excluded.status`,
        [id, v.content, v.submit ? 'submitted' : st],
      )
      if (v.submit) await notify(q, [a.project.advisor_id], { kind: 'plan', title: 'Ажлын төлөвлөгөө батлуулахаар ирлээ', link: `/projects/${id}` })
      return this.loadDefense(q, a)
    })
  }

  @Post('projects/:id/plan/decision')
  @HttpCode(200)
  async planDecision(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = planDecisionSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const a = await this.approved(q, user, id)
      if (!a.isAdvisor) throw forbidden('Төлөвлөгөөг төслийн ментор багш батална.')
      const { rows } = await q.query(
        `update project_plans set status = $2, comment = $3, decided_by = $4, decided_at = now() where project_id = $1 and status = 'submitted' returning 1`,
        [id, v.decision, v.comment || null, user.id],
      )
      if (!rows[0]) throw badRequest('Илгээсэн төлөвлөгөө алга.')
      await notify(q, await memberIds(q, id), { kind: 'plan', title: `Ажлын төлөвлөгөө ${v.decision === 'approved' ? 'батлагдлаа' : 'буцаагдлаа'}`, body: v.comment, link: '/my-project' })
      return this.loadDefense(q, a)
    })
  }

  /** Нэг төслийн хамгаалалтын бэлэн байдал (#11). */
  @Get('projects/:id/readiness')
  async readiness(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const d = await this.loadDefense(q, await projectAccess(q, user, id))
      return { readiness: d.readiness, postponed: d.postponed }
    })
  }

  /** Урьдчилсан хамгаалалтын санал (#9): оноо ба тэнцэх босгоор санал, тэнхимийн шийдвэртэй зэрэгцүүлнэ. */
  @Get('pre-defense/suggestions')
  @Roles(...MANAGERS)
  async preDefenseSuggestions(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => ({
      projects: (await this.readinessRows(q)).map((p) => ({
        project_id: p.project_id,
        title: p.title,
        members: p.members,
        advisor_name: p.advisor_name,
        suggestion: p.suggestion,
        decision: p.decision,
        differs: p.decision !== null && p.suggestion.result !== null && p.decision !== p.suggestion.result,
      })),
    }))
  }

  private async readinessRows(q: Queryable) {
    const year = await activeYearId(q)
    const { rows } = await q.query<{ project_id: number; academic_year_id: number; title: string; members: string; advisor_name: string | null; final_slot: string | null }>(
      `select p.id as project_id, p.academic_year_id, t.title, a.full_name as advisor_name,
              coalesce((select string_agg(u.full_name, ', ' order by pm.is_leader desc) from project_members pm join users u on u.id = pm.student_id
                         where pm.project_id = p.id), '') as members,
              (select s.starts_at from schedule_slots s join milestones m on m.id = s.milestone_id where m.code = 'final_defense' and s.project_id = p.id) as final_slot
         from projects p join topics t on t.id = p.topic_id left join users a on a.id = p.advisor_id
        where p.academic_year_id = $1 and p.status = 'approved'
        order by t.title`,
      [year],
    )
    const out = []
    // shortcut: төсөл бүрт loadDefense (5 жижиг query) — нэг улиралд хэдэн арван төсөл тул хангалттай; зуу давбал нэг query болгоно.
    for (const r of rows) {
      const d = await this.loadDefense(q, { project: { id: r.project_id, academic_year_id: r.academic_year_id } } as ProjectAccess)
      out.push({ ...r, postponed: d.postponed, suggestion: d.suggestion, decision: d.defense?.pre_defense_result ?? null, readiness: d.readiness })
    }
    return out
  }

  private async approved(q: Queryable, user: AuthUser, id: number) {
    const a = await projectAccess(q, user, id)
    if (a.project.status !== 'approved') throw badRequest('Зөвхөн батлагдсан төсөлд.')
    return a
  }

  private upsert(user: AuthUser, id: number, set: string, values: unknown[], check?: (a: ProjectAccess) => void) {
    return asUser(this.db, user, async (q) => {
      const a = await this.approved(q, user, id)
      check?.(a)
      await q.query(`insert into project_defense (project_id) values ($1) on conflict (project_id) do nothing`, [id])
      await q.query(`update project_defense set ${set} where project_id = $1`, [id, ...values])
      return this.loadDefense(q, a)
    })
  }

  private async loadDefense(q: Queryable, a: ProjectAccess) {
    const id = a.project.id
    const [d, plan, pre, review, postponed] = await Promise.all([
      q.query<DefenseRow>(
        `select d.*, u1.full_name as pre_defense_by_name, u2.full_name as hardcopy_by_name, u3.full_name as plagiarism_by_name, u4.full_name as suspended_by_name
           from project_defense d left join users u1 on u1.id = d.pre_defense_by left join users u2 on u2.id = d.hardcopy_by left join users u3 on u3.id = d.plagiarism_by
           left join users u4 on u4.id = d.suspended_by
          where d.project_id = $1`,
        [id],
      ),
      q.query(`select pl.*, u.full_name as decided_by_name from project_plans pl left join users u on u.id = pl.decided_by where pl.project_id = $1`, [id]),
      q.query<{ points: number | null; max_score: number; pass_pct: number }>(
        `select ms.points, m.max_score, y.pass_pct from milestones m join academic_years y on y.id = m.academic_year_id
           left join v_milestone_scores ms on ms.milestone_id = m.id and ms.project_id = $1
          where m.academic_year_id = $2 and m.code = 'pre_defense'`,
        [id, a.project.academic_year_id],
      ),
      q.query(`select 1 from reviews where project_id = $1 and status = 'submitted'`, [id]),
      q.query<{ v: boolean }>(`select project_postponed($1) as v`, [id]),
    ])
    const def = d.rows[0] ?? null
    const p = pre.rows[0]
    const suggestion = {
      points: p?.points ?? null,
      max_score: p?.max_score ?? null,
      pass_pct: p?.pass_pct ?? null,
      result: p && p.points !== null ? (p.points >= (p.max_score * p.pass_pct) / 100 ? 'passed' : 'failed') : null,
    } as const
    const preOk = def?.pre_defense_result ? def.pre_defense_result === 'passed' : suggestion.result === 'passed'
    // Хэрэглэгчийн шийдвэр (12-04): Turnitin босгогүй, зөвхөн бүртгэгдсэн байх
    const items = [
      { key: 'pre_defense', label: 'Урьдчилсан хамгаалалтад тэнцсэн', ok: preOk },
      { key: 'reference', label: 'Ментор багшийн тодорхойлолт', ok: Boolean(def?.reference_at) },
      { key: 'hardcopy', label: 'Хавтас хүлээн авсан, Turnitin % бүртгэсэн', ok: Boolean(def?.hardcopy_at) && def?.plagiarism_pct != null },
      { key: 'review', label: 'Шүүмж илгээгдсэн', ok: review.rows.length > 0 },
    ]
    return { defense: def, plan: plan.rows[0] ?? null, suggestion, postponed: postponed.rows[0]?.v ?? false, readiness: { items, ready: items.every((i) => i.ok) } }
  }

  private async submissionAccess(q: Queryable, user: AuthUser, id: number) {
    const { rows } = await q.query<{ project_id: number }>(`select project_id from submissions where id = $1`, [id])
    if (!rows[0]) throw notFound('Илгээлт олдсонгүй.')
    return projectAccess(q, user, rows[0].project_id)
  }

  private async loadComments(q: Queryable, id: number) {
    const { rows } = await q.query(
      `select c.id, c.body, c.created_at, u.full_name as author_name, u.role as author_role
         from submission_comments c join users u on u.id = c.author_id where c.submission_id = $1 order by c.created_at`,
      [id],
    )
    return { comments: rows }
  }

  private async loadExternal(q: Queryable, pid: number, mid: number) {
    const ctx = await q.query<{ title: string; thesis_type: string; milestone: { id: number; name: string; code: string; max_score: number } }>(
      `select t.title, t.thesis_type, json_build_object('id', m.id, 'name', m.name, 'code', m.code, 'max_score', m.max_score) as milestone
         from projects p join topics t on t.id = p.topic_id join milestones m on m.academic_year_id = p.academic_year_id
        where p.id = $1 and m.id = $2 and p.status = 'approved' and m.code <> 'review'`,
      [pid, mid],
    )
    const c = ctx.rows[0]
    if (!c) throw notFound('Батлагдсан төсөл эсвэл үзлэг олдсонгүй.')
    const [criteria, members] = await Promise.all([
      q.query<{ id: number }>(`select id, name, max_score, sort_order from criteria where milestone_id = $1 and thesis_type = criteria_type($1, $2) order by sort_order`, [mid, c.thesis_type]),
      q.query<{ user_id: number; evaluation: { status: string } | null }>(
        `select u.id as user_id, u.full_name, u.organization,
                (select json_build_object('id', e.id, 'status', e.status, 'feedback', e.feedback,
                          'scores', coalesce((select json_agg(json_build_object('criterion_id', s.criterion_id, 'score', s.score, 'comment', s.comment))
                                                from evaluation_scores s where s.evaluation_id = e.id), '[]'))
                   from evaluations e where e.project_id = $1 and e.milestone_id = $2 and e.evaluator_id = u.id) as evaluation
           from committee_members cm join users u on u.id = cm.user_id
          where cm.milestone_id = $2 and u.role = 'external'
          order by u.full_name`,
        [pid, mid],
      ),
    ])
    return { project_title: c.title, milestone: c.milestone, criteria: criteria.rows, members: members.rows }
  }
}

/** Гадны гишүүний үнэлгээг бичнэ (нарийн бичиг нэрийн өмнөөс, эсвэл гишүүн өөрөө холбоосоор). */
export async function writeEvaluation(q: Queryable, pid: number, mid: number, criteria: { id: number }[], v: z.infer<typeof externalSchema>) {
  const allowed = new Set(criteria.map((c) => c.id))
  if (v.scores.some((s) => !allowed.has(s.criterion_id))) throw badRequest('Шалгуур энэ үнэлгээнд хамаарахгүй.')
  const e = await q.query<{ id: number }>(
    `insert into evaluations (project_id, milestone_id, evaluator_id, feedback) values ($1, $2, $3, $4)
     on conflict (project_id, milestone_id, evaluator_id) do update set feedback = excluded.feedback returning id`,
    [pid, mid, v.evaluator_id, v.feedback],
  )
  for (const s of v.scores) {
    await q.query(
      `insert into evaluation_scores (evaluation_id, criterion_id, score, comment) values ($1, $2, $3, $4)
       on conflict (evaluation_id, criterion_id) do update set score = excluded.score, comment = excluded.comment`,
      [e.rows[0].id, s.criterion_id, s.score, s.comment],
    )
  }
  if (v.submit) await q.query(`update evaluations set status = 'submitted' where id = $1`, [e.rows[0].id])
}
