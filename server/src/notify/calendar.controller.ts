// Хуанли (4.3): тэнхимийн хугацаа (үзлэгийн эцсийн өдөр + тэнхимийн үйл явдал), хуваарьт ээлж, шүүмжийн хугацаа,
// төслийн уулзалт, хувийн. Үйл явдлыг зөвхөн багш нэмнэ: тэнхимийнхийг эрхлэгч/нарийн бичиг, уулзалтыг ментор багш.
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { isoDate, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { TEACHERS } from '../catalog/topics.controller.js'
import { memberIds, notify } from './notify.js'

const time = z.string().regex(/^\d{2}:\d{2}$/, { error: 'Цаг HH:MM хэлбэртэй.' })
const eventSchema = z.object({
  kind: z.enum(['department', 'meeting', 'personal'], { error: 'Төрлөө сонгоно уу.' }),
  title: z.string().trim().min(2, { error: 'Гарчиг 2-оос дээш тэмдэгт.' }).max(200),
  description: z.string().trim().max(2000).optional(),
  starts_on: isoDate,
  start_time: time.optional(),
  end_time: time.optional(),
  project_id: z.coerce.number().int().positive().optional(),
})
const rangeSchema = z.object({ from: isoDate, to: isoDate }).refine((r) => r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 864e5 <= 100, {
  error: 'Хугацааны муж буруу (100 хоногоос ихгүй).',
})
const MANAGER = new Set(['head', 'secretary'])

export interface CalendarItem {
  id: string
  kind: 'department' | 'defense' | 'review' | 'meeting' | 'personal'
  title: string
  subtitle: string
  date: string
  start_time: string | null
  end_time: string | null
  event_id: number | null
  editable: boolean
  link: string | null
}

@Controller()
export class CalendarController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('calendar')
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const { from, to } = rangeSchema.parse(query)
    return asUser(this.db, user, (q) => this.load(q, user, from, to))
  }

  @Post('calendar/events')
  @Roles(...TEACHERS)
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = eventSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      await this.checkKind(q, user, v.kind, v.project_id)
      const { rows } = await q.query<{ id: number }>(
        `insert into calendar_events (kind, title, description, starts_on, start_time, end_time, owner_id, project_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [v.kind, v.title, v.description ?? '', v.starts_on, v.start_time ?? null, v.end_time ?? null, user.id, v.kind === 'meeting' ? v.project_id : null],
      )
      if (v.kind === 'meeting') await notify(q, await memberIds(q, v.project_id!), { kind: 'schedule', title: `Ментор багшийн уулзалт: ${v.title}, ${v.starts_on}${v.start_time ? ` ${v.start_time}` : ''}`, link: '/' })
      return { id: rows[0].id }
    })
  }

  @Put('calendar/events/:id')
  @Roles(...TEACHERS)
  async update(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = eventSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      await this.own(q, user, id)
      await this.checkKind(q, user, v.kind, v.project_id)
      await q.query(
        `update calendar_events set kind = $2, title = $3, description = $4, starts_on = $5, start_time = $6, end_time = $7, project_id = $8 where id = $1`,
        [id, v.kind, v.title, v.description ?? '', v.starts_on, v.start_time ?? null, v.end_time ?? null, v.kind === 'meeting' ? v.project_id : null],
      )
      return { id }
    })
  }

  @Delete('calendar/events/:id')
  @Roles(...TEACHERS)
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    await asUser(this.db, user, async (q) => {
      await this.own(q, user, id)
      await q.query(`delete from calendar_events where id = $1`, [id])
    })
  }

  /** Эзэмшигч, эсвэл тэнхимийн үйл явдлыг эрхлэгч/нарийн бичиг засна. */
  private async own(q: Queryable, user: AuthUser, id: number) {
    const { rows } = await q.query<{ owner_id: number; kind: string }>(`select owner_id, kind from calendar_events where id = $1`, [id])
    if (!rows[0]) throw notFound('Үйл явдал олдсонгүй.')
    if (rows[0].owner_id !== user.id && !(rows[0].kind === 'department' && MANAGER.has(user.role))) throw forbidden('Зөвхөн үүсгэсэн хүн засна.')
  }

  private async checkKind(q: Queryable, user: AuthUser, kind: string, projectId?: number) {
    if (kind === 'department' && !MANAGER.has(user.role)) throw forbidden('Тэнхимийн үйл явдлыг эрхлэгч, нарийн бичиг нэмнэ.')
    if (kind === 'meeting') {
      if (!projectId) throw badRequest('Оруулсан мэдээллээ шалгана уу.', { project_id: 'Төслөө сонгоно уу.' })
      const { rows } = await q.query<{ advisor_id: number | null }>(`select advisor_id from projects where id = $1 and status = 'approved'`, [projectId])
      if (!rows[0]) throw badRequest('Батлагдсан төсөл олдсонгүй.')
      if (rows[0].advisor_id !== user.id && !MANAGER.has(user.role)) throw forbidden('Зөвхөн өөрийн удирдсан төсөлд уулзалт товлоно.')
    }
  }

  private async load(q: Queryable, user: AuthUser, from: string, to: string): Promise<{ items: CalendarItem[] }> {
    const staff = user.role !== 'student'
    const manager = MANAGER.has(user.role)
    // Хэрэглэгчийн хамаарах төслүүд: гишүүн, ментор багш; эрхлэгч/нарийн бичиг бүгд.
    const mine = `(select p.id from projects p where p.status = 'approved' and ($2 or p.advisor_id = $1
                    or exists (select 1 from project_members pm where pm.project_id = p.id and pm.student_id = $1)))`
    const ubDate = (c: string) => `to_char(${c} at time zone 'Asia/Ulaanbaatar', 'YYYY-MM-DD')`
    const ubTime = (c: string) => `to_char(${c} at time zone 'Asia/Ulaanbaatar', 'HH24:MI')`
    const { rows } = await q.query<CalendarItem>(
      `select 'm' || m.id as id, 'department' as kind, m.name as title,
              case when m.code = 'review' then 'Шүүмж илгээх сүүлийн өдөр' else 'Материал илгээх сүүлийн өдөр' end as subtitle,
              to_char(m.due_date, 'YYYY-MM-DD') as date, null as start_time, null as end_time, null::bigint as event_id, false as editable, null as link
         from milestones m join academic_years y on y.id = m.academic_year_id and y.is_active
        where m.due_date between $3::date and $4::date
       union all
       select 's' || s.id, 'defense', mi.name || ': ' || t.title, coalesce(s.room || ' тоот', ''),
              ${ubDate('s.starts_at')}, ${ubTime('s.starts_at')}, ${ubTime('s.ends_at')}, null, false, '/projects/' || s.project_id
         from schedule_slots s join milestones mi on mi.id = s.milestone_id join projects p on p.id = s.project_id join topics t on t.id = p.topic_id
        where (s.starts_at at time zone 'Asia/Ulaanbaatar')::date between $3::date and $4::date
          and (s.project_id in ${mine} or exists (select 1 from committee_members c where c.milestone_id = s.milestone_id and c.user_id = $1))
       union all
       select 'r' || r.id, 'review', 'Шүүмж: ' || t.title, 'Шүүмж бичих эцсийн хугацаа',
              to_char(r.due_date, 'YYYY-MM-DD'), null, null, null, false, '/reviews'
         from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id
        where r.due_date between $3::date and $4::date and r.status = 'draft' and (r.reviewer_id = $1 or $2)
       union all
       select 'e' || e.id, e.kind, e.title, e.description, to_char(e.starts_on, 'YYYY-MM-DD'),
              to_char(e.start_time, 'HH24:MI'), to_char(e.end_time, 'HH24:MI'), e.id,
              e.owner_id = $1 or (e.kind = 'department' and $2), case when e.project_id is null then null else '/projects/' || e.project_id end
         from calendar_events e
        where e.starts_on between $3::date and $4::date
          and (e.kind = 'department' or e.owner_id = $1 or (e.kind = 'meeting' and e.project_id in ${mine}))
        order by 5, 6 nulls first, 3`,
      [user.id, manager, from, to],
    )
    // Оюутанд хувийн линк /projects/:id биш өөрийн төсөл рүү
    if (!staff) for (const r of rows) if (r.link?.startsWith('/projects/')) r.link = '/my-project'
    return { items: rows }
  }
}
