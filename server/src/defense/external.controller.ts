// Гадны комиссын гишүүн (зөвхөн эцсийн хамгаалалт): системд нэвтрэхгүй, холбоос/QR-ээр нээгдэх маягтаар үнэлнэ.
// Гишүүн нь users-д role='external', is_active=false (нэвтрэх, мэдэгдэл авахгүй); үнэлгээ нь evaluations-д орж комиссын дундажид тооцогдоно.
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put } from '@nestjs/common'
import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { CONFIG, DATABASE } from '../di.js'
import type { Config } from '../config.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, HttpError, notFound } from '../common/errors.js'
import { optionalText, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js'
import { hashPassword } from '../auth/tokens.js'
import { managerIds, notify } from '../notify/notify.js'
import { MANAGERS } from '../catalog/topics.controller.js'
import { externalSchema, writeEvaluation } from './defense.controller.js'

const memberSchema = z.object({
  full_name: z.string({ error: 'Нэрээ оруулна уу.' }).trim().min(2, { error: 'Нэрээ оруулна уу.' }).max(120),
  organization: optionalText(200),
  position: optionalText(120),
})
const patchSchema = z.object({ is_active: z.boolean().optional(), regenerate: z.literal(true).optional() })
const tokenParam = z.string().regex(/^[\w-]{16,64}$/)
const publicEvalSchema = externalSchema.omit({ evaluator_id: true })
const newToken = () => randomBytes(18).toString('base64url')

interface Link {
  user_id: number
  milestone_id: number
  full_name: string
  organization: string | null
  milestone: string
  year_id: number
}

@Controller()
export class ExternalController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Get('milestones/:id/externals')
  @Roles(...MANAGERS)
  async list(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    return asUser(this.db, user, (q) => this.load(q, parseId(raw)))
  }

  @Post('milestones/:id/externals')
  @Roles('secretary')
  async create(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = memberSchema.parse(body)
    // Нэвтрэх боломжгүй санамсаргүй нууц үг; бүртгэл идэвхгүй тул нэвтрэлт, мэдэгдэл, имэйл очихгүй
    const hash = await hashPassword(randomBytes(32).toString('base64url'), this.config.bcryptCost)
    return asUser(this.db, user, async (q) => {
      const m = await q.query<{ code: string }>(`select code from milestones where id = $1`, [id])
      if (!m.rows[0]) throw notFound('Үзлэг олдсонгүй.')
      if (m.rows[0].code !== 'final_defense') throw badRequest('Гадны гишүүнийг зөвхөн эцсийн хамгаалалтад томилно.')
      const u = await q.query<{ id: number }>(
        `insert into users (email, password_hash, full_name, role, organization, position, is_active)
         values ($1, $2, $3, 'external', $4, $5, false) returning id`,
        [`external-${randomUUID()}@external.invalid`, hash, v.full_name, v.organization ?? null, v.position ?? null],
      )
      await q.query(`insert into committee_members (milestone_id, user_id, role) values ($1, $2, 'member')`, [id, u.rows[0].id])
      await q.query(`insert into external_links (user_id, milestone_id, token, created_by) values ($1, $2, $3, $4)`, [u.rows[0].id, id, newToken(), user.id])
      return this.load(q, id)
    })
  }

  /** Холбоосыг хаах/нээх эсвэл шинэчлэх (хуучин холбоос, QR ажиллахаа болино). */
  @Patch('milestones/:id/externals/:uid')
  @Roles('secretary')
  async update(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Param('uid') rawU: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = patchSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const r = await q.query(
        `update external_links set is_active = coalesce($3, is_active), token = case when $4 then $5 else token end
          where milestone_id = $1 and user_id = $2 returning user_id`,
        [id, parseId(rawU), v.is_active ?? null, !!v.regenerate, newToken()],
      )
      if (!r.rows[0]) throw notFound('Гадны гишүүн олдсонгүй.')
      return this.load(q, id)
    })
  }

  @Delete('milestones/:id/externals/:uid')
  @Roles('secretary')
  async remove(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Param('uid') rawU: string) {
    const id = parseId(raw)
    const uid = parseId(rawU)
    return asUser(this.db, user, async (q) => {
      const ev = await q.query(`select 1 from evaluations where milestone_id = $1 and evaluator_id = $2 limit 1`, [id, uid])
      if (ev.rows[0]) throw new HttpError(409, 'has_evaluations', 'Үнэлгээ өгсөн гишүүнийг хасахгүй. Холбоосыг нь хаана уу.')
      const r = await q.query(`delete from external_links where milestone_id = $1 and user_id = $2 returning user_id`, [id, uid])
      if (!r.rows[0]) throw notFound('Гадны гишүүн олдсонгүй.')
      await q.query(`delete from committee_members where milestone_id = $1 and user_id = $2`, [id, uid])
      return this.load(q, id)
    })
  }

  /** Нийтийн үнэлгээний маягт: хуваарьтай төслүүд, шалгуур, өмнө өгсөн үнэлгээ. */
  @Public()
  @Get('public/eval/:token')
  async page(@Param('token') token: string) {
    const link = await this.link(token)
    return this.as(link, (q) => this.loadForm(q, link))
  }

  @Public()
  @Put('public/eval/:token/projects/:pid')
  async save(@Param('token') token: string, @Param('pid') rawP: string, @Body() body: unknown) {
    const link = await this.link(token)
    const pid = parseId(rawP)
    const v = publicEvalSchema.parse(body)
    return this.as(link, async (q) => {
      const form = await this.loadForm(q, link)
      const p = form.projects.find((x) => x.id === pid)
      if (!p) throw notFound('Энэ төсөл таны үнэлэх жагсаалтад алга.')
      if (p.evaluation?.status === 'submitted') throw forbidden('Илгээсэн үнэлгээг засахгүй. Нарийн бичигт хандана уу.')
      await writeEvaluation(q, pid, link.milestone_id, p.criteria, { ...v, evaluator_id: link.user_id })
      if (v.submit) {
        await notify(q, await managerIds(q), {
          kind: 'grade',
          title: `Гадны гишүүн ${link.full_name} «${p.title}» (${p.members})-д үнэлгээ илгээлээ`,
          link: '/gradebook',
        })
      }
      return this.loadForm(q, link)
    })
  }

  private async link(token: string): Promise<Link> {
    if (!tokenParam.safeParse(token).success) throw notFound('Холбоос буруу байна.')
    const { rows } = await this.db.read<Link & { active: boolean }>(
      `select l.user_id, l.milestone_id, l.is_active as active, u.full_name, u.organization, m.name as milestone, m.academic_year_id as year_id
         from external_links l join users u on u.id = l.user_id join milestones m on m.id = l.milestone_id
        where l.token = $1`,
      [token],
    )
    if (!rows[0]) throw notFound('Холбоос буруу эсвэл шинэчлэгдсэн байна.')
    if (!rows[0].active) throw new HttpError(410, 'link_closed', 'Энэ холбоосыг хаасан байна. Нарийн бичигт хандана уу.')
    return rows[0]
  }

  /** Аудит, trigger-т гишүүний нэрээр бичигдэнэ. */
  private as<T>(link: Link, fn: (q: Queryable) => Promise<T>) {
    return this.db.tx({ userId: link.user_id, role: 'external' }, fn)
  }

  private async loadForm(q: Queryable, link: Link) {
    const { rows } = await q.query<{ id: number; title: string; members: string; criteria: { id: number }[]; evaluation: { status: string } | null }>(
      `select p.id, t.title, t.thesis_type,
              coalesce((select string_agg(u.full_name, ', ' order by pm.is_leader desc) from project_members pm join users u on u.id = pm.student_id
                         where pm.project_id = p.id), '') as members,
              (select json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'room', s.room)
                 from schedule_slots s where s.milestone_id = $1 and s.project_id = p.id) as slot,
              coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'max_score', c.max_score,
                                          'rubric', coalesce((select json_agg(json_build_object('label', r.label, 'min_score', r.min_score, 'max_score', r.max_score, 'description', r.description)
                                                                order by r.max_score desc) from rubric_levels r where r.criterion_id = c.id), '[]'))
                                          order by c.sort_order)
                          from criteria c where c.milestone_id = $1 and c.thesis_type = criteria_type($1, t.thesis_type)), '[]') as criteria,
              (select json_build_object('status', e.status, 'feedback', e.feedback,
                        'scores', coalesce((select json_agg(json_build_object('criterion_id', s.criterion_id, 'score', s.score)) from evaluation_scores s where s.evaluation_id = e.id), '[]'))
                 from evaluations e where e.project_id = p.id and e.milestone_id = $1 and e.evaluator_id = $3) as evaluation
         from projects p join topics t on t.id = p.topic_id
        where p.academic_year_id = $2 and p.status = 'approved' and not project_postponed(p.id)
        order by (select s.starts_at from schedule_slots s where s.milestone_id = $1 and s.project_id = p.id) nulls last, t.title, p.id`,
      [link.milestone_id, link.year_id, link.user_id],
    )
    return { member: { full_name: link.full_name, organization: link.organization }, milestone: link.milestone, projects: rows }
  }

  private async load(q: Queryable, milestoneId: number) {
    const { rows } = await q.query(
      `select u.id as user_id, u.full_name, u.organization, u.position, l.token, l.is_active,
              (select count(*)::int from evaluations e where e.milestone_id = l.milestone_id and e.evaluator_id = u.id and e.status = 'submitted') as submitted
         from external_links l join users u on u.id = l.user_id
        where l.milestone_id = $1 order by l.created_at`,
      [milestoneId],
    )
    return { externals: rows }
  }
}
