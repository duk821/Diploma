// Үнэлгээний тэмдэглэлийн дэвтэр (#3, #6): үзлэг бүрийн төсөл × үнэлэгчийн төлөв, сануулга,
// тэнхимийн Excel тайлан (#5), шүүмжийн .docx (#4). Протокол → defense/protocol.controller.ts (зөвхөн жинхэнэ хамгаалалт).
// Үнэлэгч = тэнхимийн эрхлэгч(үүд) + төслийн ментор багш + тухайн үзлэгийн комисс (evaluations ELIGIBLE-тэй ижил).
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import ExcelJS from 'exceljs'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { projectAccess } from '../common/access.js'
import { parseId } from '../common/validation.js'
import { attachment } from '../common/docx.js'
import { notify } from '../notify/notify.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { reviewSheetDocx } from '../reviews/review-sheet.js'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const remindSchema = z.object({ user_ids: z.array(z.coerce.number().int().positive()).max(200).optional() })

export type EvaluatorRole = 'advisor' | 'committee' | 'head'
export interface StatusEvaluator {
  user_id: number
  full_name: string
  role: EvaluatorRole
  committee_role: string | null
  organization: string | null
  status: 'none' | 'draft' | 'submitted'
  evaluation_id: number | null
  total: number | null
  max_total: number | null
  feedback: string | null
  scores: { criterion_id: number; score: number }[]
}
export interface StatusProject {
  project_id: number
  title: string
  thesis_type: string
  members: { full_name: string; student_code: string }[]
  advisor_name: string | null
  slot: { starts_at: string; ends_at: string; room: string | null } | null
  points: number | null
  submitted: number
  postponed: boolean
  complete: boolean
  evaluators: StatusEvaluator[]
}
interface Milestone {
  id: number
  code: string
  name: string
  max_score: number
  due_date: string | null
  room: string | null
  academic_year_id: number
  year_name: string
}

const ROLE_LABEL: Record<EvaluatorRole, string> = { advisor: 'Ментор багш', committee: 'Комисс', head: 'Эрхлэгч' }

@Controller()
export class NotebookController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Үнэлгээний явц (#6): төсөл бүрийн үнэлэгчид, төлөв, оноо; оноотой төслийн тоо. */
  @Get('milestones/:id/evaluation-status')
  @Roles('head', 'secretary')
  async status(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    return asUser(this.db, user, (q) => loadStatus(q, parseId(raw)))
  }

  /** Илгээгээгүй үнэлэгчдэд сануулга (#6). user_ids өгвөл зөвхөн тэдэнд. Үнэлэгч бүрт нэг мэдэгдэл. */
  @Post('milestones/:id/remind')
  @Roles('head', 'secretary')
  @HttpCode(200)
  async remind(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const v = remindSchema.parse(body ?? {})
    return asUser(this.db, user, async (q) => {
      const s = await loadStatus(q, parseId(raw))
      if (s.milestone.code === 'review') throw badRequest('Шүүмжийн сануулгыг шүүмжийн хуудаснаас.')
      const pending = new Map<number, number>()
      for (const p of s.projects) {
        if (p.postponed) continue
        for (const e of p.evaluators) {
          if (e.status === 'submitted' || (v.user_ids && !v.user_ids.includes(e.user_id))) continue
          pending.set(e.user_id, (pending.get(e.user_id) ?? 0) + 1)
        }
      }
      for (const [uid, n] of pending) {
        await notify(q, [uid], {
          kind: 'reminder',
          title: `${s.milestone.name}: ${n} төслийн үнэлгээ дутуу байна`,
          body: s.milestone.due_date ? `Хугацаа: ${s.milestone.due_date}` : '',
          link: '/evaluations',
        })
      }
      return { reminded: pending.size, evaluations: [...pending.values()].reduce((a, b) => a + b, 0) }
    })
  }

  /** Үзлэгийн тайлан (#5): нэгтгэл (шалгуурын дундаж, оноо) + үнэлэгч бүрийн хуудас. */
  @Get('milestones/:id/report.xlsx')
  @Roles('head', 'secretary')
  async report(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Res({ passthrough: true }) res: Response) {
    return asUser(this.db, user, async (q) => {
      const s = await loadStatus(q, parseId(raw))
      const criteria = await q.query<{ id: number; name: string; max_score: number; thesis_type: string }>(
        `select id, name, max_score, thesis_type from criteria where milestone_id = $1 order by thesis_type, sort_order`,
        [s.milestone.id],
      )
      // shortcut: шалгуурын нэрээр багана нэгтгэнэ (төрөл бүрд ижил нэр байвал нэг багана) — тэнхимийн албан загвар ирвэл баганыг тааруулна.
      const names = [...new Set(criteria.rows.map((c) => c.name))]
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet('Нэгтгэл')
      ws.addRow([`${s.milestone.year_name} · ${s.milestone.name} (${s.milestone.max_score} оноо)`]).font = { bold: true, size: 13 }
      ws.addRow([])
      const header = ['№', 'Оюутны код', 'Оюутан', 'Сэдэв', 'Ментор багш', ...names, `Оноо /${s.milestone.max_score}`, 'Үнэлэгч', 'Төлөв']
      ws.addRow(header).font = { bold: true }
      s.projects.forEach((p, i) => {
        const done = p.evaluators.filter((e) => e.status === 'submitted')
        const avg = (name: string) => {
          const ids = new Set(criteria.rows.filter((c) => c.name === name && c.thesis_type === p.thesis_type).map((c) => c.id))
          const xs = done.flatMap((e) => e.scores.filter((x) => ids.has(x.criterion_id)).map((x) => Number(x.score)))
          return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null
        }
        ws.addRow([
          i + 1,
          p.members.map((m) => m.student_code).join(', '),
          p.members.map((m) => m.full_name).join(', '),
          p.title,
          p.advisor_name,
          ...names.map(avg),
          p.points,
          p.submitted,
          p.postponed ? 'Хойшилсон' : p.complete ? 'Бүрэн' : 'Дутуу',
        ])
      })
      ws.columns.forEach((c, i) => (c.width = [5, 14, 24, 44, 20][i] ?? 14))
      const ev = wb.addWorksheet('Үнэлэгчид')
      ev.addRow(['Сэдэв', 'Үнэлэгч', 'Үүрэг', 'Төлөв', 'Нийт', 'Макс', 'Санал, зөвлөмж']).font = { bold: true }
      for (const p of s.projects) {
        for (const e of p.evaluators) {
          ev.addRow([p.title, e.full_name, ROLE_LABEL[e.role], e.status === 'submitted' ? 'Илгээсэн' : e.status === 'draft' ? 'Ноорог' : 'Үнэлээгүй', e.total, e.max_total, e.feedback])
        }
      }
      ev.columns.forEach((c, i) => (c.width = [44, 22, 12, 12, 8, 8, 60][i]))
      res.setHeader('Content-Type', XLSX)
      res.setHeader('Content-Disposition', attachment(`${s.milestone.name} тайлан.xlsx`, `milestone-${s.milestone.id}-report.xlsx`))
      return new StreamableFile(Buffer.from(await wb.xlsx.writeBuffer()))
    })
  }

  /** Шүүмжийн хуудас .docx: сэдвийн төрлөөр тэнхимийн 4 загварын аль нэгийг автоматаар сонгоно. Шүүмжлэгч, эрхлэгч, нарийн бичиг; гишүүн зөвхөн илгээсний дараа. */
  @Get('reviews/:id/review.docx')
  async reviewDocx(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Res({ passthrough: true }) res: Response) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{
        project_id: number
        status: string
        title: string
        thesis_type: string
        reviewer_name: string
        significance: string
        ideas: string
        analysis: string
        weaknesses: string
        conclusion: string
        criteria: (number | null)[]
        score_percent: number | null
        members: string
      }>(
        `select r.project_id, r.status, r.significance, r.ideas, r.analysis, r.weaknesses, r.conclusion, r.criteria, r.score_percent, t.title, t.thesis_type,
                u.full_name as reviewer_name,
                coalesce((select string_agg(su.full_name, ', ' order by m.is_leader desc, su.full_name)
                            from project_members m join users su on su.id = m.student_id where m.project_id = p.id), '') as members
           from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id
           join users u on u.id = r.reviewer_id
          where r.id = $1`,
        [id],
      )
      const r = rows[0]
      if (!r) throw notFound('Шүүмж олдсонгүй.')
      const a = await projectAccess(q, user, r.project_id)
      if (!(a.isReviewer || a.isStaff || (a.isMember && r.status === 'submitted'))) throw forbidden()
      const buf = await reviewSheetDocx({
        thesis_type: r.thesis_type,
        title: r.title,
        students: r.members,
        reviewer: r.reviewer_name,
        criteria: (r.criteria ?? []).map((v) => (v == null ? null : Number(v))),
        score_percent: r.score_percent == null ? null : Number(r.score_percent),
        sections: { significance: r.significance, ideas: r.ideas, analysis: r.analysis, weaknesses: r.weaknesses, conclusion: r.conclusion },
        draft: r.status !== 'submitted',
      })
      res.setHeader('Content-Type', DOCX)
      res.setHeader('Content-Disposition', attachment(`Шүүмжийн хуудас - ${r.members || r.title.slice(0, 60)}.docx`, `review-${id}.docx`))
      return new StreamableFile(buf)
    })
  }
}

export async function loadStatus(q: Queryable, milestoneId: number) {
  const m = await q.query<Milestone>(
    `select m.id, m.code::text as code, m.name, m.max_score, m.due_date, m.room,
            m.academic_year_id, y.name as year_name
       from milestones m join academic_years y on y.id = m.academic_year_id where m.id = $1`,
    [milestoneId],
  )
  const milestone = m.rows[0]
  if (!milestone) throw notFound('Үзлэг олдсонгүй.')
  const { rows } = await q.query<Omit<StatusProject, 'complete'>>(
    `with pr as (
       select p.id, p.advisor_id from projects p where p.academic_year_id = $2 and p.status = 'approved'
     ),
     ev as (
       -- нэг хүн олон үүрэгтэй бол ментор багш > комисс > эрхлэгч
       select distinct on (project_id, user_id) project_id, user_id, role, committee_role from (
         select pr.id as project_id, pr.advisor_id as user_id, 'advisor' as role, null::text as committee_role, 1 as rank from pr where pr.advisor_id is not null
         union all
         select pr.id, c.user_id, 'committee', c.role::text, 2 from pr cross join committee_members c where c.milestone_id = $1
         union all
         select pr.id, u.id, 'head', null, 3 from pr cross join users u where u.role = 'head' and u.is_active
       ) x where $3 <> 'review'
       order by project_id, user_id, rank
     )
     select p.id as project_id, t.title, t.thesis_type, a.full_name as advisor_name,
            coalesce((select json_agg(json_build_object('full_name', su.full_name, 'student_code', su.student_code) order by pm.is_leader desc, su.full_name)
                        from project_members pm join users su on su.id = pm.student_id where pm.project_id = p.id), '[]') as members,
            (select json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'room', s.room) from schedule_slots s where s.milestone_id = $1 and s.project_id = p.id) as slot,
            ms.points, coalesce(ms.evaluator_count, 0) as submitted, project_postponed(p.id) as postponed,
            coalesce((select json_agg(json_build_object(
                        'user_id', ev.user_id, 'full_name', u.full_name, 'role', ev.role, 'committee_role', ev.committee_role, 'organization', u.organization,
                        'status', coalesce(e.status::text, 'none'), 'evaluation_id', e.id, 'total', et.total, 'max_total', et.max_total, 'feedback', e.feedback,
                        'scores', coalesce((select json_agg(json_build_object('criterion_id', sc.criterion_id, 'score', sc.score)) from evaluation_scores sc where sc.evaluation_id = e.id), '[]'))
                        order by case ev.role when 'advisor' then 1 when 'committee' then 2 else 3 end, u.full_name)
                        from ev join users u on u.id = ev.user_id
                        left join evaluations e on e.project_id = ev.project_id and e.milestone_id = $1 and e.evaluator_id = ev.user_id
                        left join v_evaluator_totals et on et.evaluation_id = e.id and e.status = 'submitted'
                       where ev.project_id = p.id), '[]') as evaluators
       from projects p
       join topics t on t.id = p.topic_id
       left join users a on a.id = p.advisor_id
       left join v_milestone_scores ms on ms.project_id = p.id and ms.milestone_id = $1
      where p.id in (select id from pr)
      order by (select s.starts_at from schedule_slots s where s.milestone_id = $1 and s.project_id = p.id) nulls last, t.title`,
    [milestoneId, milestone.academic_year_id, milestone.code],
  )
  const projects: StatusProject[] = rows.map((p) => ({ ...p, complete: p.submitted > 0 }))
  const active = projects.filter((p) => !p.postponed)
  return {
    milestone,
    projects,
    summary: {
      projects: active.length,
      complete: active.filter((p) => p.complete).length,
      missing: active.reduce((n, p) => n + p.evaluators.filter((e) => e.status !== 'submitted').length, 0),
    },
  }
}
