// Төсөл = сэдвийн хүсэлт (logic.docx 4.6, 4.8, 5.2).
// Оюутан нээлттэй сэдэв сонгох эсвэл өөрийн сэдвээ санал болгоход ≤2 хамтрагчийн кодтой шууд submitted үүснэ.
// Нэг сэдэвт нэг идэвхтэй хүсэлт (projects_topic_active_uk): түрүүлсэн нь авна.
// Шийдвэр: тэнхим (эрхлэгч, нарийн бичиг). Батлахад ментор багш оноогдоно (сонгоогүй бол сэдвийн багш).
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId, projectAccess } from '../common/access.js'
import { parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { managerIds, memberIds, notify } from '../notify/notify.js'
import { MANAGERS, topicSchema } from '../catalog/topics.controller.js'

/** Багийн бүрэлдэхүүн өөрчлөх, илгээх боломжтой төлөв. */
const EDITABLE = ['draft', 'revision_requested', 'rejected']

const studentCode = z.string().trim().toUpperCase().min(1)
const createSchema = z
  .object({
    topic_id: z.coerce.number().int().positive().optional(),
    topic: topicSchema.optional(),
    member_codes: z.array(studentCode).max(2, { error: 'Хамгийн ихдээ 2 хамтрагч нэмнэ.' }).default([]),
  })
  .refine((v) => !!v.topic_id !== !!v.topic, { path: ['topic_id'], error: 'Сэдвээ сонгох эсвэл өөрийн сэдвээ бичнэ үү.' })
  .refine((v) => new Set(v.member_codes).size === v.member_codes.length, { path: ['member_codes'], error: 'Хамтрагчийн код давхардсан байна.' })
const advisorSchema = z.object({ advisor_id: z.coerce.number({ error: 'Ментор багшаа сонгоно уу.' }).int().positive() })
const approveTopicSchema = advisorSchema.extend({ topic_id: z.coerce.number().int().positive() })
const repoSchema = z.object({
  repo_url: z.string().trim().max(500).refine((v) => v === '' || /^https:\/\/\S+$/.test(v), { error: 'https:// -ээр эхэлсэн холбоос оруулна уу.' }),
})
const memberSchema = z.object({
  student_code: z.string({ error: 'Оюутны кодыг оруулна уу.' }).trim().toUpperCase().min(1, { error: 'Оюутны кодыг оруулна уу.' }),
})
const decisionSchema = z
  .object({
    decision: z.enum(['approved', 'revision_requested', 'rejected'], { error: 'Шийдвэрээ сонгоно уу.' }),
    comment: z.string().trim().max(2000).optional(),
    advisor_id: z.coerce.number().int().positive().optional(),
  })
  .refine((v) => v.decision === 'approved' || (v.comment ?? '').length > 0, { path: ['comment'], error: 'Засвар хүсэх, татгалзахад тайлбар заавал.' })
const cancelRequestSchema = z.object({ reason: z.string().trim().min(1, { error: 'Цуцлах шалтгаанаа бичнэ үү.' }).max(1000) })
const cancelDecisionSchema = z.object({ approve: z.boolean({ error: 'Шийдвэрээ сонгоно уу.' }) })
/** Сэдвийн сангийн сэдвийг эзэмшиж буй төлөв: эдгээрт цуцлахад тэнхимийн зөвшөөрөл хэрэгтэй. */
const HOLDING = ['submitted', 'revision_requested', 'approved']

const listQuery = z.object({
  year_id: z.coerce.number().int().positive().optional(),
  status: z.enum(['draft', 'submitted', 'revision_requested', 'rejected', 'approved']).optional(),
})

const PROJECT_SELECT = `
  select p.*, t.title, t.title_en, t.thesis_type, tt.name as thesis_type_name, tt.min_members, tt.max_members,
         t.proposed_by, pu.full_name as proposed_by_name, pu.role as proposed_by_role, a.full_name as advisor_name,
         coalesce((select json_agg(json_build_object('student_id', u.id, 'full_name', u.full_name, 'student_code', u.student_code,
                                                      'email', u.email, 'is_leader', m.is_leader) order by m.is_leader desc, u.full_name)
                     from project_members m join users u on u.id = m.student_id where m.project_id = p.id), '[]') as members,
         pt.total_points, pt.max_points, pt.missing_count
    from projects p
    join topics t on t.id = p.topic_id
    join thesis_types tt on tt.code = t.thesis_type
    join users pu on pu.id = t.proposed_by
    left join users a on a.id = p.advisor_id
    left join v_project_totals pt on pt.project_id = p.id`

@Controller('projects')
export class ProjectsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Post()
  @Roles('student')
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = createSchema.parse(body)
    const id = await asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      let topicId = v.topic_id
      if (v.topic) {
        // Оюутны өөрийн сэдэв: зөвхөн энэ хүсэлтэд харьяалагдана (бусдад харагдахгүй), тэнхим батлахад taken.
        const t = v.topic
        const r = await q.query<{ id: number }>(
          `insert into topics (academic_year_id, thesis_type, title, title_en, problem, objective, expected_result, organization, proposed_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
          [year, t.thesis_type, t.title, t.title_en ?? null, t.problem, t.objective, t.expected_result, t.organization ?? null, user.id],
        )
        topicId = r.rows[0].id
      } else {
        const { rows } = await q.query<{ status: string; academic_year_id: number; proposed_by: number }>(`select status, academic_year_id, proposed_by from topics where id = $1`, [topicId])
        const t = rows[0]
        if (!t) throw notFound('Сэдэв олдсонгүй.')
        if (t.academic_year_id !== year) throw badRequest('Энэ сэдэв идэвхтэй улиралд хамаарахгүй.')
        // R2: сонгогдсон/хаагдсан/хэлэлцүүлэгт сэдвийг API-аар ч сонгохгүй.
        // Оюутан өөрийн сэдвийн сангаас (proposed) сонгож болно
        if (t.status !== 'open' && !(t.status === 'proposed' && Number(t.proposed_by) === user.id)) throw badRequest('Энэ сэдэв сонгох боломжгүй (хаагдсан эсвэл сонгогдсон).')
      }
      const p = await q.query<{ id: number }>(`insert into projects (topic_id, academic_year_id) values ($1, $2) returning id`, [topicId, year])
      const pid = p.rows[0].id
      await q.query(`insert into project_members (project_id, academic_year_id, student_id, is_leader) values ($1, $2, $3, true)`, [pid, year, user.id])
      for (const code of v.member_codes) {
        const { rows } = await q.query<{ id: number }>(`select id from users where upper(student_code) = $1 and role = 'student' and is_active`, [code])
        if (!rows[0]) throw badRequest('Оруулсан мэдээллээ шалгана уу.', { member_codes: `${code} кодтой идэвхтэй оюутан олдсонгүй.` })
        if (rows[0].id === user.id) throw badRequest('Оруулсан мэдээллээ шалгана уу.', { member_codes: 'Өөрийн кодыг хамтрагчаар оруулахгүй.' })
        await q.query(`insert into project_members (project_id, academic_year_id, student_id) values ($1, $2, $3)`, [pid, year, rows[0].id])
      }
      await this.assertMinMembers(q, pid)
      // Хүсэлт шууд тэнхимд очно; давхар хүсэлтийг projects_topic_active_uk хориглоно.
      await q.query(`update projects set status = 'submitted' where id = $1`, [pid])
      await notify(q, await managerIds(q), { kind: 'topic', title: v.topic ? 'Оюутан өөрийн сэдвийг санал болголоо' : 'Сэдвийн шинэ хүсэлт ирлээ', link: '/topics' })
      return pid
    })
    return this.detail(user, id)
  }

  @Get('mine')
  @Roles('student')
  async mine(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query<{ id: number }>(
        `select p.id from projects p join project_members m on m.project_id = p.id
          where m.student_id = $1 and p.academic_year_id = $2`,
        [user.id, await activeYearId(q)],
      ),
    )
    return rows[0] ? this.detail(user, rows[0].id) : { project: null }
  }

  /** Эрхлэгч/нарийн бичиг: бүгд; багш: өөрийн удирдсан ба өөрийн сэдвийн; шүүмжлэгч: оноогдсон; комисс: тухайн улирлын батлагдсан. */
  @Get()
  @Roles('head', 'secretary', 'advisor', 'reviewer')
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const f = listQuery.parse(query)
    const { rows } = await asUser(this.db, user, async (q) => {
      const params: unknown[] = [f.year_id ?? (await activeYearId(q))]
      const where = ['p.academic_year_id = $1']
      if (f.status) where.push(`p.status = $${params.push(f.status)}`)
      if (user.role !== 'head' && user.role !== 'secretary') {
        const me = params.push(user.id)
        where.push(`(p.advisor_id = $${me} or t.proposed_by = $${me}
                     or exists (select 1 from reviews r where r.project_id = p.id and r.reviewer_id = $${me})
                     or (p.status = 'approved' and exists (select 1 from committee_members c join milestones ms on ms.id = c.milestone_id
                                                            where ms.academic_year_id = p.academic_year_id and c.user_id = $${me})))`)
      }
      return q.query(`${PROJECT_SELECT} where ${where.join(' and ')} order by p.status, t.title`, params)
    })
    return { projects: rows }
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    return this.detail(user, parseId(raw))
  }

  @Post(':id/members')
  async addMember(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { student_code } = memberSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      // Тэнхим (эрхлэгч, нарийн бичиг) батлагдсан төсөлд ч гишүүн нэмж баг бүрдүүлнэ; оноо төсөлд тул багаар тооцогдоно
      const a = (MANAGERS as readonly string[]).includes(user.role) ? await projectAccess(q, user, id) : await this.leaderOnly(q, user, id)
      const { rows } = await q.query<{ id: number }>(`select id from users where upper(student_code) = $1 and role = 'student' and is_active`, [student_code])
      if (!rows[0]) throw notFound('Ийм кодтой идэвхтэй оюутан олдсонгүй.')
      // Гишүүний дээд тоо, оюутны эрхийг trigger шалгана; нэг улиралд нэг төсөл — unique.
      await q.query(`insert into project_members (project_id, academic_year_id, student_id) values ($1, $2, $3)`, [id, a.project.academic_year_id, rows[0].id])
    })
    return this.detail(user, id)
  }

  /** Ахлагч бусдыг хасна; гишүүн өөрөө гарна. Ахлагч өөрөө гарахгүй (төслийг устгана). */
  @Delete(':id/members/:studentId')
  async removeMember(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Param('studentId') rawStudent: string) {
    const id = parseId(raw)
    const studentId = parseId(rawStudent)
    const leaving = studentId === user.id
    await asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      if (a.isStaff) {
        const { rows } = await q.query(`select 1 from project_members where project_id = $1 and student_id = $2 and is_leader`, [id, studentId])
        if (rows[0]) throw badRequest('Ахлагчийг хасахгүй.')
      } else {
        if (!(a.isLeader || (leaving && a.isMember))) throw forbidden('Зөвхөн ахлагч гишүүн хасна.')
        if (leaving && a.isLeader) throw badRequest('Ахлагч төслөөс гарахгүй. Төслийг устгана уу.')
        if (!EDITABLE.includes(a.project.status)) throw badRequest('Хянагдаж буй эсвэл батлагдсан төслийн бүрэлдэхүүнийг өөрчлөхгүй.')
      }
      const { rows } = await q.query(`delete from project_members where project_id = $1 and student_id = $2 returning student_id`, [id, studentId])
      if (!rows[0]) throw notFound('Энэ оюутан төслийн гишүүн биш.')
    })
    return leaving ? { project: null } : this.detail(user, id)
  }

  /** Засвар хүссэн/татгалзсан хүсэлтийг засаад дахин илгээнэ (revision_requested/rejected → submitted). */
  @Post(':id/resubmit')
  @HttpCode(200)
  async resubmit(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const a = await this.leaderOnly(q, user, id)
      const { rows } = await q.query<{ status: string; own: boolean }>(
        `select t.status, u.role = 'student' as own from topics t join users u on u.id = t.proposed_by where t.id = $1`,
        [a.project.topic_id],
      )
      // Багшийн сэдэв нээлттэй байх ёстой; оюутны өөрийн сэдэв proposed хэвээр.
      if (rows[0].status !== (rows[0].own ? 'proposed' : 'open')) throw badRequest('Сэдэв хаагдсан эсвэл өөр багт олгогдсон.')
      await this.assertMinMembers(q, id)
      await q.query(`update projects set status = 'submitted' where id = $1`, [id])
    })
    return this.detail(user, id)
  }

  /**
   * Ахлагч цуцална. Оюутны өөрийн санал болгосон сэдэв: шууд (батлагдсан ч), сэдэв нь хамт устгагдана.
   * Сэдвийн сангийн сэдэв эзэмшиж буй (HOLDING) бол шууд биш — /cancel-request-ээр тэнхимд хүсэлт илгээнэ.
   */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      if (!a.isLeader) throw forbidden('Зөвхөн ахлагч төслийг устгана.')
      const { rows } = await q.query<{ topic_id: number; own: boolean }>(
        `select p.topic_id, u.role = 'student' as own from projects p join topics t on t.id = p.topic_id join users u on u.id = t.proposed_by where p.id = $1`,
        [id],
      )
      const own = !!rows[0]?.own
      if (!own && HOLDING.includes(a.project.status)) throw badRequest('Сэдвийн сангаас сонгосон сэдвийг цуцлахад тэнхимд хүсэлт илгээнэ.')
      await q.query(`delete from projects where id = $1`, [id])
      if (own) {
        await q.query(`delete from topics where id = $1 and not exists (select 1 from projects where topic_id = $1)`, [rows[0].topic_id])
        if (a.project.status === 'approved') await notify(q, await managerIds(q), { kind: 'topic', title: 'Оюутан өөрийн батлагдсан сэдвээ цуцаллаа', link: '/topics' })
      }
    })
  }

  /** Сэдвийн сангийн сэдвийг цуцлах хүсэлт (ахлагч) → тэнхимд мэдэгдэнэ. */
  @Post(':id/cancel-request')
  @Roles('student')
  @HttpCode(200)
  async requestCancel(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { reason } = cancelRequestSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      await this.leaderOnly(q, user, id, HOLDING)
      const { rows } = await q.query(
        `update projects p set cancel_requested_at = now(), cancel_reason = $2
          where p.id = $1 and p.cancel_requested_at is null
            and exists (select 1 from topics t join users u on u.id = t.proposed_by where t.id = p.topic_id and u.role <> 'student')
          returning p.id`,
        [id, reason],
      )
      if (!rows[0]) throw badRequest('Цуцлах хүсэлт аль хэдийн илгээгдсэн эсвэл өөрийн сэдвийг шууд цуцална.')
      await notify(q, await managerIds(q), { kind: 'topic', title: 'Оюутан сэдвээ цуцлах хүсэлт илгээлээ', body: reason, link: `/projects/${id}` })
    })
    return this.detail(user, id)
  }

  /** Тэнхим цуцлах хүсэлтийг шийднэ: зөвшөөрвөл төсөл устаж, сэдэв дахин нээгдэнэ; татгалзвал хүсэлт арилна. */
  @Post(':id/cancel-decision')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async decideCancel(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { approve } = cancelDecisionSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ topic_id: number; cancel_requested_at: string | null }>(`select topic_id, cancel_requested_at from projects where id = $1`, [id])
      if (!rows[0]) throw notFound('Төсөл олдсонгүй.')
      if (!rows[0].cancel_requested_at) throw badRequest('Цуцлах хүсэлт алга.')
      const members = await memberIds(q, id)
      if (approve) {
        await q.query(`delete from projects where id = $1`, [id])
        await q.query(`update topics set status = 'open' where id = $1 and status = 'taken'`, [rows[0].topic_id])
      } else {
        await q.query(`update projects set cancel_requested_at = null, cancel_reason = null where id = $1`, [id])
      }
      await notify(q, members, { kind: 'decision', title: approve ? 'Сэдэв цуцлах хүсэлт зөвшөөрөгдлөө' : 'Сэдэв цуцлах хүсэлт татгалзагдлаа', link: approve ? '/topics' : '/my-project' })
    })
    return approve ? { project: null } : this.detail(user, id)
  }

  /** Тэнхим оюутны санал болгосон сэдвийг сэдвийн сангаас шууд батална: хүсэлт илгээгээгүй бол санал болгосон оюутны нэр дээр төсөл үүснэ. */
  @Post('approve-topic')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async approveTopic(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = approveTopicSchema.parse(body)
    const { id, warning } = await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ status: string; academic_year_id: number; proposed_by: number; role: string; project_id: number | null }>(
        `select t.status, t.academic_year_id, t.proposed_by, u.role, (select p.id from projects p where p.topic_id = t.id order by p.id desc limit 1) as project_id
           from topics t join users u on u.id = t.proposed_by where t.id = $1 for update of t`,
        [v.topic_id],
      )
      const t = rows[0]
      if (!t) throw notFound('Сэдэв олдсонгүй.')
      if (t.role !== 'student' || t.status !== 'proposed') throw badRequest('Зөвхөн хэлэлцүүлэгт байгаа, оюутны санал болгосон сэдвийг батална.')
      let pid = t.project_id
      if (!pid) {
        pid = (await q.query<{ id: number }>(`insert into projects (topic_id, academic_year_id) values ($1, $2) returning id`, [v.topic_id, t.academic_year_id])).rows[0].id
        await q.query(`insert into project_members (project_id, academic_year_id, student_id, is_leader) values ($1, $2, $3, true)`, [pid, t.academic_year_id, t.proposed_by])
      }
      await this.assertMinMembers(q, pid)
      // Засвар хүссэн/татгалзсан хүсэлтийг ч тэнхим батлан дуусгаж болно; decide_project зөвхөн submitted-ийг авна.
      await q.query(`update projects set status = 'submitted' where id = $1 and status <> 'submitted'`, [pid])
      await q.query(`select decide_project($1, 'approved', null, $2, $3)`, [pid, user.id, v.advisor_id])
      await notify(q, await memberIds(q, pid), { kind: 'decision', title: 'Сэдвийн хүсэлт: батлагдлаа', link: '/my-project' })
      return { id: pid, warning: await this.loadWarning(q, pid) }
    })
    return { ...(await this.detail(user, id)), warning }
  }

  @Post(':id/decision')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async decide(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = decisionSchema.parse(body)
    const warning = await asUser(this.db, user, async (q) => {
      await q.query(`select decide_project($1, $2, $3, $4, $5)`, [id, v.decision, v.comment ?? null, user.id, v.advisor_id ?? null])
      const label = { approved: 'батлагдлаа', revision_requested: 'засвар хүссэн', rejected: 'татгалзсан' }[v.decision as string] ?? v.decision
      await notify(q, await memberIds(q, id), { kind: 'decision', title: `Сэдвийн хүсэлт: ${label}`, body: v.comment ?? '', link: '/my-project' })
      return v.decision === 'approved' ? this.loadWarning(q, id) : null
    })
    return { ...(await this.detail(user, id)), warning }
  }

  /** Ментор багш солих (тэнхим). Ачаалал хэтэрвэл хориглохгүй, анхааруулна (advisor_load_max). */
  @Patch(':id/advisor')
  @Roles(...MANAGERS)
  async setAdvisor(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { advisor_id } = advisorSchema.parse(body)
    const warning = await asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      if (a.project.status !== 'approved') throw badRequest('Зөвхөн батлагдсан төсөлд ментор багш ононо.')
      await q.query(`update projects set advisor_id = $1 where id = $2`, [advisor_id, id])
      return this.loadWarning(q, id)
    })
    return { ...(await this.detail(user, id)), warning }
  }

  /** Repository холбоос (GitHub, Hugging Face Spaces г.м): гишүүн, ментор багш, тэнхим тавина; хоосон бол арилгана. */
  @Patch(':id/repo')
  async setRepo(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { repo_url } = repoSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      if (!(a.isMember || a.isAdvisor || a.isStaff)) throw forbidden('Зөвхөн төслийн гишүүн, ментор багш холбоос тавина.')
      await q.query(`update projects set repo_url = $1 where id = $2`, [repo_url || null, id])
    })
    return this.detail(user, id)
  }

  private async loadWarning(q: Queryable, id: number): Promise<string | null> {
    const { rows } = await q.query<{ n: number; max: number; name: string }>(
      `select (select count(*)::int from projects x where x.advisor_id = p.advisor_id and x.academic_year_id = p.academic_year_id and x.status = 'approved') as n,
              y.advisor_load_max as max, u.full_name as name
         from projects p join academic_years y on y.id = p.academic_year_id join users u on u.id = p.advisor_id
        where p.id = $1`,
      [id],
    )
    const r = rows[0]
    return r && r.n > r.max ? `${r.name} ${r.n} төсөл удирдаж байна (хязгаар ${r.max}).` : null
  }

  private async assertMinMembers(q: Queryable, id: number) {
    const { rows } = await q.query<{ n: number; min: number }>(
      `select (select count(*)::int from project_members where project_id = p.id) as n, tt.min_members as min
         from projects p join topics t on t.id = p.topic_id join thesis_types tt on tt.code = t.thesis_type where p.id = $1`,
      [id],
    )
    if (rows[0].n < rows[0].min) throw badRequest(`Энэ төрлийн төсөлд хамгийн багадаа ${rows[0].min} гишүүн байна.`)
  }

  private async leaderOnly(q: Queryable, user: AuthUser, id: number, allowed = EDITABLE) {
    const a = await projectAccess(q, user, id)
    if (!a.isLeader) throw forbidden('Зөвхөн багийн ахлагч энэ үйлдлийг хийнэ.')
    if (!allowed.includes(a.project.status)) throw badRequest('Хянагдаж буй эсвэл батлагдсан төслийг өөрчлөхгүй.')
    return a
  }

  /** Төслийн бүрэн мэдээлэл: гишүүд, шийдвэрийн түүх, milestone-ийн оноо, хуваарь, шүүмжийн төлөв. */
  async detail(user: AuthUser, id: number) {
    return asUser(this.db, user, async (q) => {
      const a = await projectAccess(q, user, id)
      const [p, decisions, scores, schedule, review] = await Promise.all([
        q.query(`${PROJECT_SELECT} where p.id = $1`, [id]),
        q.query(
          `select d.decision, d.comment, d.created_at, u.full_name as decided_by_name
             from topic_decisions d join users u on u.id = d.decided_by where d.project_id = $1 order by d.created_at desc`,
          [id],
        ),
        q.query(
          `select s.milestone_id, s.code, s.name, s.sort_order, s.max_score, s.points, s.evaluator_count, s.spread_pct, y.divergence_pct
             from v_milestone_scores s join projects p on p.id = s.project_id join academic_years y on y.id = p.academic_year_id
            where s.project_id = $1 order by s.sort_order`,
          [id],
        ),
        q.query(`select s.*, m.name as milestone_name from schedule_slots s join milestones m on m.id = s.milestone_id where s.project_id = $1 order by s.starts_at`, [id]),
        q.query(
          `select r.id, r.status, r.due_date, r.submitted_at, u.full_name as reviewer_name ${a.isMember ? '' : ', r.reviewer_id'}
             from reviews r join users u on u.id = r.reviewer_id where r.project_id = $1`,
          [id],
        ),
      ])
      return {
        project: p.rows[0],
        decisions: decisions.rows,
        milestone_scores: scores.rows,
        schedule: schedule.rows,
        review: review.rows[0] ?? null,
        access: { is_member: a.isMember, is_leader: a.isLeader, is_advisor: a.isAdvisor, is_reviewer: a.isReviewer, is_committee: a.isCommittee, is_staff: a.isStaff },
      }
    })
  }
}

