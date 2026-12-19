// Milestone (I–III үзлэг, урьдчилсан/эцсийн хамгаалалт, шүүмж), шалгуур, рубрик, комисс, хуваарь.
// Тохируулах: эрхлэгч, нарийн бичиг. Унших: бүх нэвтэрсэн (оюутан шалгуур, хуваарийг харна).
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { badRequest, HttpError, notFound } from '../common/errors.js'
import { activeYearId } from '../common/access.js'
import { isoDate, optionalText, parseId, score, text } from '../common/validation.js'
import { memberIds, notify } from '../notify/notify.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const STAFF = ['head', 'secretary'] as const
const CODES = ['insp1', 'insp2', 'insp3', 'insp4', 'pre_defense', 'final_defense', 'review'] as const
/** Явцын үзлэгийн тоо улиралд (нарийн бичиг тохируулна); урьдчилсан, эцсийн хамгаалалт тус бүр 1 (milestones_uk). */
const MIN_INSPECTIONS = 2

const milestoneFields = {
  code: z.enum(CODES, { error: 'Milestone-ийн төрөл буруу.' }),
  name: text(100),
  sort_order: z.coerce.number().int().min(1).max(20).optional(),
  max_score: score.max(100, { error: '100-аас ихгүй.' }).refine((v) => v > 0, { error: '0-ээс их байна.' }),
  start_date: isoDate.nullable().optional(),
  due_date: isoDate.nullable().optional(),
  room: optionalText(100),
  instructions: z.string().trim().max(4000).optional(),
}
const createMilestone = z.object(milestoneFields)
const updateMilestone = z
  .object({ ...milestoneFields, is_open: z.boolean() })
  .omit({ code: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })
const criterionSchema = z.object({
  thesis_type: z.string().min(1, { error: 'Дипломын төрлийг сонгоно уу.' }),
  name: text(300),
  description: z.string().trim().max(4000).default(''),
  /** Өгөөгүй бол тогтмол 4; оноо өгсөн хуучин багцад бусад шалгууртай ижил жинтэй. */
  max_score: score.refine((v) => v > 0, { error: '0-ээс их байна.' }).optional(),
  sort_order: z.coerce.number().int().min(1).max(50).optional(),
})
const rubricSchema = z.object({
  levels: z
    .array(
      z
        .object({ label: text(50), min_score: score, max_score: score, description: z.string().trim().max(1000).default('') })
        .refine((l) => l.min_score <= l.max_score, { path: ['max_score'], error: 'Дээд оноо доод онооноос бага байж болохгүй.' }),
    )
    .max(10),
})
const committeeSchema = z.object({
  members: z.array(z.object({ user_id: z.coerce.number().int().positive(), role: z.enum(['chair', 'member', 'secretary']).default('member') })).max(15),
})
const slotSchema = z
  .object({ project_id: z.coerce.number().int().positive(), starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }), room: optionalText(100) })
  .refine((v) => v.starts_at < v.ends_at, { path: ['ends_at'], error: 'Дуусах цаг эхлэхээс хойш байна.' })

const iso = z.iso.datetime({ offset: true })
const bulkSchema = z.object({
  slots: z
    .array(z.object({ project_id: z.coerce.number().int().positive(), starts_at: iso.nullable(), ends_at: iso.nullable(), room: z.string().trim().max(60).nullish() }))
    .min(1)
    .max(300),
  notify: z.boolean().default(false),
})
type BulkSlot = z.infer<typeof bulkSchema>['slots'][number]

/** Илгээсэн slot-уудын дунд нэг өрөөнд (өрөөгүйг нэг өрөө гэж үзнэ) цаг давхцвал өрөөний нэрийг буцаана. */
export function roomOverlap(slots: BulkSlot[]): string | null {
  const timed = slots.filter((x) => x.starts_at && x.ends_at)
  for (let i = 0; i < timed.length; i++)
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i], b = timed[j]
      const room = (x: BulkSlot) => (x.room ?? '').trim().toLowerCase()
      if (room(a) === room(b) && new Date(a.starts_at!) < new Date(b.ends_at!) && new Date(b.starts_at!) < new Date(a.ends_at!)) return a.room?.trim() || 'өрөөгүй'
    }
  return null
}

const UB_WHEN = new Intl.DateTimeFormat('mn-MN', { timeZone: 'Asia/Ulaanbaatar', dateStyle: 'medium', timeStyle: 'short' })

@Controller('milestones')
export class MilestonesController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Улирлын milestone-ууд шалгуур, рубрик, комиссын хамт. */
  @Get()
  async list(@CurrentUser() user: AuthUser, @Query('year_id') rawYear?: string) {
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `select m.*,
                coalesce((select json_agg(json_build_object('id', c.id, 'thesis_type', c.thesis_type, 'name', c.name, 'description', c.description, 'max_score', c.max_score,
                                                             'sort_order', c.sort_order,
                                                             'rubric', coalesce((select json_agg(r order by r.max_score desc) from rubric_levels r where r.criterion_id = c.id), '[]'))
                                           order by c.thesis_type, c.sort_order)
                            from criteria c where c.milestone_id = m.id), '[]') as criteria,
                coalesce((select json_agg(json_build_object('user_id', u.id, 'full_name', u.full_name, 'role', cm.role, 'external', u.role = 'external') order by cm.role, u.full_name)
                            from committee_members cm join users u on u.id = cm.user_id where cm.milestone_id = m.id), '[]') as committee
           from milestones m where m.academic_year_id = $1 order by m.sort_order`,
        [rawYear ? parseId(rawYear) : await activeYearId(q)],
      ),
    )
    const total = rows.reduce((s, m) => s + Number((m as { max_score: number }).max_score), 0)
    return { milestones: rows, total_max_score: total, structure_ok: total === 100 }
  }

  @Post()
  @Roles(...STAFF)
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = createMilestone.parse(body)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query(
        `insert into milestones (academic_year_id, code, name, sort_order, max_score, start_date, due_date, room)
         values ($1, $2, $3, milestone_rank($2::milestone_code), $4, $5, $6, $7) returning *`,
        [await activeYearId(q), v.code, v.name, v.max_score, v.start_date ?? null, v.due_date ?? null, v.room ?? null],
      ),
    )
    return { milestone: rows[0] }
  }

  /** Зөвхөн явцын үзлэгийг устгана: үнэлгээ, материалгүй бөгөөд улиралд дор хаяж 2 үзлэг үлдэнэ. */
  @Delete(':id')
  @Roles(...STAFF)
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ code: string; n: number; used: boolean }>(
        `select m.code::text as code,
                (select count(*)::int from milestones x where x.academic_year_id = m.academic_year_id and x.code::text like 'insp%') as n,
                exists (select 1 from evaluations e where e.milestone_id = m.id) or exists (select 1 from submissions s where s.milestone_id = m.id) as used
           from milestones m where m.id = $1`,
        [id],
      )
      const m = rows[0]
      if (!m) throw notFound('Үе шат олдсонгүй.')
      if (!m.code.startsWith('insp')) throw badRequest('Урьдчилсан, эцсийн хамгаалалт, шүүмжийг устгахгүй (заавал байна).')
      if (m.n <= MIN_INSPECTIONS) throw badRequest(`Улиралд дор хаяж ${MIN_INSPECTIONS} явцын үзлэг байна.`)
      if (m.used) throw new HttpError(409, 'in_use', 'Үнэлгээ эсвэл материалтай үзлэгийг устгахгүй.')
      await q.query(`delete from milestones where id = $1`, [id])
    })
  }

  @Patch(':id')
  @Roles(...STAFF)
  async update(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = updateMilestone.parse(body)
    const sets: string[] = []
    const params: unknown[] = []
    for (const [key, value] of Object.entries(v)) sets.push(`${key} = $${params.push(value ?? null)}`)
    const { rows } = await asUser(this.db, user, async (q) => {
      if (v.max_score !== undefined) {
        const g = await q.query<{ locked: boolean }>(
          `select y.grade_status <> 'open' and m.max_score <> $2 as locked
             from milestones m join academic_years y on y.id = m.academic_year_id where m.id = $1`,
          [id, v.max_score],
        )
        if (g.rows[0]?.locked) throw new HttpError(409, 'grades_locked', 'Дүн тулгагдсан эсвэл батлагдсан тул үе шатны оноог өөрчлөхгүй. Эрхлэгч эхлээд дүнг дахин нээнэ.')
      }
      return q.query(`update milestones set ${sets.join(', ')} where id = $${params.push(id)} returning *`, params)
    })
    if (!rows[0]) throw notFound('Milestone олдсонгүй.')
    return { milestone: rows[0] }
  }

  @Post(':id/criteria')
  @Roles(...STAFF)
  async addCriterion(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = criterionSchema.parse(body)
    const { rows } = await asUser(this.db, user, async (q) => {
      const m = await q.query<{ code: string }>(`select code from milestones where id = $1`, [id])
      if (!m.rows[0]) throw notFound('Milestone олдсонгүй.')
      if (m.rows[0].code === 'review') throw badRequest('Шүүмжийг хувиар үнэлдэг тул шалгуур нэмэхгүй.')
      // Дараалал өгөөгүй бол тухайн төрлийн сүүлийнхийн дараа
      return q.query(
        `insert into criteria (milestone_id, thesis_type, name, description, max_score, sort_order)
         values ($1, $2, $3, $4, coalesce($5::numeric, (select max(max_score) from criteria where milestone_id = $1 and thesis_type = $2), 4), coalesce($6, (select coalesce(max(sort_order), 0) + 1 from criteria where milestone_id = $1 and thesis_type = $2)))
         returning *`,
        [id, v.thesis_type, v.name, v.description, v.max_score ?? null, v.sort_order ?? null],
      )
    })
    return { criterion: rows[0] }
  }

  @Patch('criteria/:cid')
  @Roles(...STAFF)
  async updateCriterion(@CurrentUser() user: AuthUser, @Param('cid') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = criterionSchema.omit({ thesis_type: true, description: true }).extend({ description: z.string().trim().max(4000) }).partial().parse(body)
    if (!Object.keys(v).length) throw badRequest('Өөрчлөх талбар алга.')
    const sets: string[] = []
    const params: unknown[] = []
    for (const [key, value] of Object.entries(v)) sets.push(`${key} = $${params.push(value)}`)
    const { rows } = await asUser(this.db, user, async (q) => {
      if (v.max_score !== undefined) {
        const used = await q.query(`select 1 from evaluation_scores s join criteria c on c.id = s.criterion_id where c.id = $1 and c.max_score <> $2 limit 1`, [id, v.max_score])
        if (used.rows[0]) throw new HttpError(409, 'criterion_scored', 'Оноо өгөгдсөн шалгуурын дээд оноог өөрчлөхгүй.')
      }
      return q.query(`update criteria set ${sets.join(', ')} where id = $${params.push(id)} returning *`, params)
    })
    if (!rows[0]) throw notFound('Шалгуур олдсонгүй.')
    return { criterion: rows[0] }
  }

  /** Оноо өгсөн шалгуурыг устгахгүй (FK) — алдааг ойлгомжтой болгоно. */
  @Delete('criteria/:cid')
  @Roles(...STAFF)
  @HttpCode(204)
  async deleteCriterion(@CurrentUser() user: AuthUser, @Param('cid') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const used = await q.query(`select 1 from evaluation_scores where criterion_id = $1 limit 1`, [id])
      if (used.rows[0]) throw new HttpError(409, 'criterion_scored', 'Оноо өгөгдсөн шалгуурыг устгах боломжгүй.')
      const { rows } = await q.query(`delete from criteria where id = $1 returning id`, [id])
      if (!rows[0]) throw notFound('Шалгуур олдсонгүй.')
    })
  }

  /** Рубрикийн түвшнүүдийг бүхэлд нь солино. */
  @Put('criteria/:cid/rubric')
  @Roles(...STAFF)
  async setRubric(@CurrentUser() user: AuthUser, @Param('cid') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { levels } = rubricSchema.parse(body)
    const { rows } = await asUser(this.db, user, async (q) => {
      const c = await q.query<{ max_score: number }>(`select max_score from criteria where id = $1`, [id])
      if (!c.rows[0]) throw notFound('Шалгуур олдсонгүй.')
      if (levels.some((l) => l.max_score > c.rows[0].max_score)) throw badRequest(`Түвшний оноо шалгуурын дээд оноо (${c.rows[0].max_score})-оос хэтрэхгүй.`)
      await q.query(`delete from rubric_levels where criterion_id = $1`, [id])
      for (const l of levels) {
        await q.query(`insert into rubric_levels (criterion_id, label, min_score, max_score, description) values ($1, $2, $3, $4, $5)`, [
          id,
          l.label,
          l.min_score,
          l.max_score,
          l.description,
        ])
      }
      return q.query(`select * from rubric_levels where criterion_id = $1 order by max_score desc`, [id])
    })
    return { rubric: rows }
  }

  /** Комиссын бүрэлдэхүүнийг бүхэлд нь солино. Зөвхөн нарийн бичиг; гишүүн нь оюутнаас бусад идэвхтэй бүртгэлтэй хэрэглэгч. */
  @Put(':id/committee')
  @Roles('secretary')
  async setCommittee(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { members } = committeeSchema.parse(body)
    if (new Set(members.map((m) => m.user_id)).size !== members.length) throw badRequest('Нэг хүн комисст давхар орохгүй.')
    if (members.filter((m) => m.role === 'chair').length > 1) throw badRequest('Комисс нэг л даргатай.')
    await asUser(this.db, user, async (q) => {
      const m = await q.query(`select 1 from milestones where id = $1`, [id])
      if (!m.rows[0]) throw notFound('Milestone олдсонгүй.')
      if (members.length) {
        const ok = await q.query<{ n: number }>(
          `select count(*)::int as n from users where id = any($1::bigint[]) and is_active and role not in ('student', 'external')`,
          [members.map((x) => x.user_id)],
        )
        if (ok.rows[0].n !== members.length) throw badRequest('Комисст оюутнаас бусад идэвхтэй бүртгэлтэй хэрэглэгч орно.')
      }
      const before = new Set((await q.query<{ user_id: number }>(`select user_id from committee_members where milestone_id = $1`, [id])).rows.map((r) => Number(r.user_id)))
      // Гадны гишүүдийг тусад нь (externals) удирдана — энд хасагдахгүй
      await q.query(`delete from committee_members where milestone_id = $1 and user_id not in (select user_id from external_links)`, [id])
      for (const x of members) await q.query(`insert into committee_members (milestone_id, user_id, role) values ($1, $2, $3)`, [id, x.user_id, x.role])
      const added = members.map((x) => x.user_id).filter((u) => !before.has(u))
      const name = (await q.query<{ name: string }>(`select name from milestones where id = $1`, [id])).rows[0].name
      await notify(q, added, { kind: 'schedule', title: `Таныг «${name}»-ийн комисст орууллаа`, link: '/evaluations' })
    })
    return this.list(user)
  }

  @Get(':id/schedule')
  async schedule(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(
        `select s.*, t.title, coalesce((select string_agg(u.full_name, ', ' order by m.is_leader desc) from project_members m join users u on u.id = m.student_id
                                         where m.project_id = s.project_id), '') as members
           from schedule_slots s join projects p on p.id = s.project_id join topics t on t.id = p.topic_id
          where s.milestone_id = $1 order by s.starts_at`,
        [id],
      ),
    )
    return { schedule: rows }
  }

  /** Төслийн хуваарь оноох/шинэчлэх (төсөл бүрт milestone-д нэг). Зөвхөн батлагдсан төсөл. */
  @Put(':id/schedule')
  @Roles(...STAFF)
  async setSlot(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    if (body && typeof body === 'object' && 'slots' in body) return this.setSlots(user, id, raw, bulkSchema.parse(body))
    const v = slotSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const p = await q.query(
        `select 1 from projects p join milestones m on m.academic_year_id = p.academic_year_id where p.id = $1 and m.id = $2 and p.status = 'approved'`,
        [v.project_id, id],
      )
      if (!p.rows[0]) throw badRequest('Энэ улирлын батлагдсан төсөлд л хуваарь ононо.')
      await q.query(
        `insert into schedule_slots (milestone_id, project_id, starts_at, ends_at, room) values ($1, $2, $3, $4, $5)
         on conflict (milestone_id, project_id) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, room = excluded.room`,
        [id, v.project_id, v.starts_at, v.ends_at, v.room ?? null],
      )
      const ms = await q.query<{ name: string }>(`select name from milestones where id = $1`, [id])
      const when = UB_WHEN.format(new Date(v.starts_at))
      await notify(q, await memberIds(q, v.project_id), { kind: 'schedule', title: `${ms.rows[0]?.name ?? 'Үзлэг'}: ${when}${v.room ? `, ${v.room} тоот` : ''}`, link: '/my-project' })
    })
    return this.schedule(user, raw)
  }

  /** /schedule хуудас: засварласан мөрүүдийг нэг дор. Цаггүй slot → хуваарийг устгана. */
  private async setSlots(user: AuthUser, id: number, raw: string, v: z.infer<typeof bulkSchema>) {
    for (const x of v.slots) {
      if (!x.starts_at !== !x.ends_at) throw badRequest('Эхлэх, дуусах цагийг хоёуланг нь оруулна уу.')
      if (x.starts_at && new Date(x.starts_at) >= new Date(x.ends_at!)) throw badRequest('Дуусах цаг эхлэхээс хойш байна.', { ends_at: 'Дуусах цаг эхлэхээс хойш байна.' })
    }
    if (new Set(v.slots.map((x) => x.project_id)).size !== v.slots.length) throw badRequest('Нэг төсөл давхар орсон байна.')
    const clash = roomOverlap(v.slots)
    if (clash) throw new HttpError(409, 'overlap', `Нэг өрөөнд (${clash}) хоёр төслийн цаг давхцаж байна.`)
    const ids = v.slots.map((x) => x.project_id)
    await asUser(this.db, user, async (q) => {
      const ok = await q.query<{ n: number }>(
        `select count(*)::int as n from projects p join milestones m on m.academic_year_id = p.academic_year_id
          where m.id = $1 and p.id = any($2) and p.status = 'approved'`,
        [id, ids],
      )
      if (ok.rows[0].n !== ids.length) throw badRequest('Энэ улирлын батлагдсан төсөлд л хуваарь ононо.')
      // Эхлээд устгаад дахин оруулна: хоёр төслийн цагийг солих үед түр давхцал гарахгүй
      await q.query(`delete from schedule_slots where milestone_id = $1 and project_id = any($2)`, [id, ids])
      const ms = await q.query<{ name: string }>(`select name from milestones where id = $1`, [id])
      for (const x of v.slots) {
        if (!x.starts_at) continue
        const room = x.room?.trim() || null
        await q.query(`insert into schedule_slots (milestone_id, project_id, starts_at, ends_at, room) values ($1, $2, $3, $4, $5)`, [id, x.project_id, x.starts_at, x.ends_at, room])
        if (v.notify) {
          const title = `${ms.rows[0]?.name ?? 'Үзлэг'} цаг: ${UB_WHEN.format(new Date(x.starts_at))}${room ? `, ${room}` : ''}`
          await notify(q, await memberIds(q, x.project_id), { kind: 'schedule', title, link: '/my-project' })
        }
      }
    })
    return this.schedule(user, raw)
  }

  @Delete(':id/schedule/:projectId')
  @Roles(...STAFF)
  @HttpCode(204)
  async deleteSlot(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Param('projectId') rawP: string) {
    const { rows } = await asUser(this.db, user, (q) =>
      q.query(`delete from schedule_slots where milestone_id = $1 and project_id = $2 returning id`, [parseId(raw), parseId(rawP)]),
    )
    if (!rows[0]) throw notFound('Хуваарь олдсонгүй.')
  }
}
