// Сэдвийн сан (logic.docx 4.6, 5.1).
// Багш (advisor, head, secretary) санал болгоно → proposed («Хэлэлцүүлэгт», зөвхөн багш нарт).
// Тэнхим (head, secretary) нийтэлнэ → open. Батлагдсан төсөлтэй → taken. taken/closed засагдахгүй.
// Оюутан зөвхөн нээлттэй, хэн ч хүсэлт гаргаагүй сэдэв ба өөрийн төслийн сэдвийг харна; хэлэлцүүлэг, бусдын нэр харахгүй.
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { activeYearId } from '../common/access.js'
import { optionalText, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { rankSimilar, similarTopics } from './similarity.js'

export const TEACHERS = ['advisor', 'head', 'secretary'] as const
export const MANAGERS = ['head', 'secretary'] as const
const STAFF = ['advisor', 'head', 'secretary', 'reviewer'] as const
const isManager = (u: AuthUser) => (MANAGERS as readonly string[]).includes(u.role)
const isStaff = (u: AuthUser) => (STAFF as readonly string[]).includes(u.role)

export const topicFields = {
  thesis_type: z.string({ error: 'Дипломын төрлийг сонгоно уу.' }).min(1, { error: 'Дипломын төрлийг сонгоно уу.' }),
  title: z.string({ error: 'Сэдвийн нэрийг оруулна уу.' }).trim().min(5, { error: 'Сэдвийн нэр хамгийн багадаа 5 тэмдэгт.' }).max(300),
  title_en: optionalText(300),
  problem: z.string().trim().max(4000).default(''),
  objective: z.string().trim().max(4000).default(''),
  expected_result: z.string().trim().max(4000).default(''),
  organization: optionalText(200),
}
export const topicSchema = z.object(topicFields)
const updateSchema = z
  .object(topicFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })
const commentSchema = z.object({ body: z.string({ error: 'Сэтгэгдлээ бичнэ үү.' }).trim().min(1, { error: 'Сэтгэгдлээ бичнэ үү.' }).max(4000) })
const voteSchema = z.object({
  vote: z.enum(['approve', 'revise', 'reject'], { error: 'Саналаа сонгоно уу.' }),
  comment: z.string().trim().max(2000).default(''),
})
const listQuery = z.object({
  year_id: z.coerce.number().int().positive().optional(),
  status: z.enum(['proposed', 'open', 'taken', 'closed']).optional(),
  mine: z.enum(['true', 'false']).optional(),
})

const similarQuery = z.object({ title: z.string().trim().min(5).max(300), exclude_id: z.coerce.number().int().positive().optional() })

const ACTIVE = `p.status in ('submitted', 'revision_requested', 'approved')`

/** Багш нарт: хүсэлт/сонгосон оюутнууд, хэлэлцүүлгийн тоо. */
const STAFF_SELECT = `
  select t.*, tt.name as thesis_type_name, tt.min_members, tt.max_members,
         coalesce(ol.name, u.full_name) as proposed_by_name, case when ol.id is null then u.role::text else 'organization' end as proposed_by_role,
         ol.name as org_link_name,
         (select p.status from projects p where p.topic_id = t.id and ${ACTIVE} limit 1) as request_status,
         (select string_agg(su.full_name, ', ' order by m.is_leader desc)
            from projects p join project_members m on m.project_id = p.id join users su on su.id = m.student_id
           where p.topic_id = t.id and ${ACTIVE}) as students,
         (select count(*)::int from topic_comments c where c.topic_id = t.id) as comment_count,
         (select json_build_object(
                   'approve', count(*) filter (where v.vote = 'approve'), 'revise', count(*) filter (where v.vote = 'revise'),
                   'reject', count(*) filter (where v.vote = 'reject'),
                   'voters', coalesce(json_agg(json_build_object('user_id', v.user_id, 'full_name', vu.full_name, 'vote', v.vote, 'comment', v.comment) order by v.updated_at), '[]'))
            from topic_votes v join users vu on vu.id = v.user_id where v.topic_id = t.id) as votes
    from topics t join thesis_types tt on tt.code = t.thesis_type join users u on u.id = t.proposed_by left join org_links ol on ol.id = t.org_link_id`

/** Оюутанд: бусдын нэр, хүсэлтийн төлөвгүй. $2 = оюутны id. */
const STUDENT_SELECT = `
  select t.id, t.academic_year_id, t.thesis_type, t.title, t.title_en, t.problem, t.objective, t.expected_result, t.organization,
         t.status, t.created_at, tt.name as thesis_type_name, tt.min_members, tt.max_members,
         coalesce((select ol.name from org_links ol where ol.id = t.org_link_id), u.full_name) as proposed_by_name,
         exists (select 1 from projects p join project_members m on m.project_id = p.id where p.topic_id = t.id and m.student_id = $2) as is_mine,
         t.proposed_by = $2 as is_own,
         exists (select 1 from projects p where p.topic_id = t.id and p.status in ('submitted', 'approved')) as locked
    from topics t join thesis_types tt on tt.code = t.thesis_type join users u on u.id = t.proposed_by`
const STUDENT_VISIBLE = `((t.status = 'open' and not exists (select 1 from projects p where p.topic_id = t.id and ${ACTIVE}))
   or t.proposed_by = $2
   or exists (select 1 from projects p join project_members m on m.project_id = p.id where p.topic_id = t.id and m.student_id = $2))`

interface TopicRow {
  id: number
  title: string
  status: 'proposed' | 'open' | 'taken' | 'closed'
  proposed_by: number
  proposed_by_role: string
}

@Controller('topics')
export class TopicsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const f = listQuery.parse(query)
    const { rows } = await asUser(this.db, user, async (q) => {
      const year = f.year_id ?? (await activeYearId(q))
      if (user.role === 'student') {
        const where = ['t.academic_year_id = $1', STUDENT_VISIBLE]
        return q.query(`${STUDENT_SELECT} where ${where.join(' and ')} order by t.created_at desc`, [year, user.id])
      }
      const params: unknown[] = [year]
      const where = ['t.academic_year_id = $1']
      if (f.status) where.push(`t.status = $${params.push(f.status)}`)
      if (f.mine === 'true') where.push(`t.proposed_by = $${params.push(user.id)}`)
      return q.query<TopicRow>(`${STAFF_SELECT} where ${where.join(' and ')} order by t.created_at desc`, params)
    })
    if (user.role === 'student') return { topics: rows }
    const similar = similarTopics(rows as TopicRow[])
    return { topics: (rows as TopicRow[]).map((t) => ({ ...t, similar: similar.get(t.id) ?? [] })) }
  }

  /** Шинэ сэдвийн нэрийг бичих үед: энэ болон өмнөх улирлын төстэй сэдвүүд (#13). ':id'-ээс өмнө байх ёстой. */
  @Get('similar')
  @Roles(...TEACHERS)
  async similar(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const f = similarQuery.parse(query)
    const { rows } = await asUser(this.db, user, (q) =>
      q.query<{ id: number; title: string; year_name: string; status: string }>(
        `select t.id, t.title, t.status, y.name as year_name from topics t join academic_years y on y.id = t.academic_year_id where t.id <> coalesce($1, 0)`,
        [f.exclude_id ?? null],
      ),
    )
    return { similar: rankSimilar(f.title, rows, (t) => t.title).map((x) => ({ ...x.item, score: x.score })) }
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      if (user.role === 'student') {
        const { rows } = await q.query(`${STUDENT_SELECT} where t.id = $1 and ${STUDENT_VISIBLE}`, [id, user.id])
        if (!rows[0]) throw notFound('Сэдэв олдсонгүй.')
        return { topic: rows[0] }
      }
      const { rows } = await q.query(`${STAFF_SELECT} where t.id = $1`, [id])
      if (!rows[0]) throw notFound('Сэдэв олдсонгүй.')
      const comments = await q.query(
        `select c.id, c.body, c.created_at, c.author_id, u.full_name as author_name
           from topic_comments c join users u on u.id = c.author_id where c.topic_id = $1 order by c.created_at`,
        [id],
      )
      return { topic: rows[0], comments: comments.rows }
    })
  }

  /** Багш, оюутан санал болгоно (proposed). Оюутан хэдэн ч сэдэв оруулж, аль нэгээр нь төслийн хүсэлт гаргана. */
  @Post()
  @Roles(...TEACHERS, 'student')
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = topicSchema.parse(body)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query<{ id: number }>(
        `insert into topics (academic_year_id, thesis_type, title, title_en, problem, objective, expected_result, organization, proposed_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [await activeYearId(q), v.thesis_type, v.title, v.title_en ?? null, v.problem, v.objective, v.expected_result, v.organization ?? null, user.id],
      ),
    )
    return this.get(user, String(rows[0].id))
  }

  /** Санал болгосон хүн эсвэл тэнхим засна. Оюутан өөрийн сэдвийг хүсэлт хянагдаж/батлагдаагүй үед засна. */
  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = updateSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const t = await this.editable(q, user, id)
      if (user.role === 'student') {
        const { rows } = await q.query(`select 1 from projects where topic_id = $1 and status in ('submitted', 'approved')`, [t.id])
        if (rows[0]) throw badRequest('Хянагдаж буй эсвэл батлагдсан хүсэлтийн сэдвийг засахгүй.')
      }
      const sets: string[] = []
      const params: unknown[] = []
      for (const [key, value] of Object.entries(v)) sets.push(`${key} = $${params.push(value ?? null)}`)
      await q.query(`update topics set ${sets.join(', ')} where id = $${params.push(id)}`, params)
    })
    return this.get(user, raw)
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      await this.editable(q, user, id)
      const { rows } = await q.query(`select 1 from projects where topic_id = $1 limit 1`, [id])
      if (rows[0]) throw badRequest('Төсөл (хүсэлт) холбогдсон сэдвийг устгахгүй.')
      await q.query(`delete from topics where id = $1`, [id])
    })
  }

  @Post(':id/publish')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async publish(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const t = await this.load(q, id)
      if (t.status !== 'proposed') throw badRequest('Зөвхөн хэлэлцүүлэгт байгаа сэдвийг нийтэлнэ.')
      if (t.proposed_by_role === 'student') throw badRequest('Оюутны санал болгосон сэдвийг төслийн шийдвэрээр батална.')
      await q.query(`update topics set status = 'open' where id = $1`, [id])
    })
    return this.get(user, raw)
  }

  @Post(':id/close')
  @HttpCode(200)
  async close(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      await this.editable(q, user, id)
      const { rows } = await q.query(`select 1 from projects p where p.topic_id = $1 and ${ACTIVE}`, [id])
      if (rows[0]) throw badRequest('Хүсэлт ирсэн сэдвийг хаахгүй. Эхлээд хүсэлтийг шийдвэрлэнэ үү.')
      await q.query(`update topics set status = 'closed' where id = $1`, [id])
    })
    return this.get(user, raw)
  }

  @Post(':id/reopen')
  @Roles(...MANAGERS)
  @HttpCode(200)
  async reopen(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      const t = await this.load(q, id)
      if (t.status !== 'closed') throw badRequest('Зөвхөн хаагдсан сэдвийг нээнэ.')
      await q.query(`update topics set status = 'open' where id = $1`, [id])
    })
    return this.get(user, raw)
  }

  @Post(':id/comments')
  @Roles(...STAFF)
  async comment(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = commentSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      await this.load(q, id)
      await q.query(`insert into topic_comments (topic_id, author_id, body) values ($1, $2, $3)`, [id, user.id, v.body])
    })
    return this.get(user, raw)
  }

  /** Багш бүр хэлэлцүүлэгт байгаа сэдэвт нэг санал (дахин өгвөл солигдоно). Сайжруулах, татгалзахад тайлбар заавал. */
  @Put(':id/vote')
  @Roles(...STAFF)
  async vote(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = voteSchema.parse(body)
    if (v.vote !== 'approve' && !v.comment) throw badRequest('Сайжруулах, татгалзах саналд тайлбар бичнэ үү.', { comment: 'Тайлбар заавал.' })
    await asUser(this.db, user, async (q) => {
      const t = await this.load(q, id)
      if (t.status !== 'proposed') throw badRequest('Зөвхөн хэлэлцүүлэгт байгаа сэдэвт санал өгнө.')
      await q.query(
        `insert into topic_votes (topic_id, user_id, vote, comment) values ($1, $2, $3, $4)
         on conflict (topic_id, user_id) do update set vote = excluded.vote, comment = excluded.comment, updated_at = now()`,
        [id, user.id, v.vote, v.comment],
      )
    })
    return this.get(user, raw)
  }

  private async load(q: Queryable, id: number): Promise<TopicRow> {
    const { rows } = await q.query<TopicRow>(`${STAFF_SELECT} where t.id = $1`, [id])
    if (!rows[0]) throw notFound('Сэдэв олдсонгүй.')
    return rows[0]
  }

  /** Засах/устгах/хаах: санал болгосон хүн эсвэл тэнхим; taken/closed түгжээтэй. */
  private async editable(q: Queryable, user: AuthUser, id: number) {
    const t = await this.load(q, id)
    if (t.proposed_by !== user.id && !isManager(user)) throw forbidden('Зөвхөн санал болгосон хүн эсвэл тэнхим засна.')
    if (!isStaff(user) && user.role !== 'student') throw forbidden()
    if (t.status === 'taken' || t.status === 'closed') throw badRequest('Сонгогдсон эсвэл хаагдсан сэдэв түгжээтэй.')
    return t
  }
}
