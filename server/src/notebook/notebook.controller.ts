// Үнэлгээний тэмдэглэлийн дэвтэр (#3, #6): үзлэг бүрийн төсөл × үнэлэгчийн төлөв, сануулга,
// тэнхимийн Excel тайлан (#5), протокол ба шүүмжийн .docx (#4).
// Үнэлэгч = тэнхимийн эрхлэгч(үүд) + төслийн удирдагч + тухайн үзлэгийн комисс (evaluations ELIGIBLE-тэй ижил).
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import ExcelJS from 'exceljs'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { projectAccess } from '../common/access.js'
import { parseId } from '../common/validation.js'
import { attachment, docx, type Block } from '../common/docx.js'
import { notify } from '../notify/notify.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const remindSchema = z.object({ user_ids: z.array(z.coerce.number().int().positive()).max(200).optional() })
const projectQuery = z.object({ project_id: z.coerce.number().int().positive().optional() })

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
  quorum: number
  due_date: string | null
  room: string | null
  academic_year_id: number
  year_name: string
}

const ROLE_LABEL: Record<EvaluatorRole, string> = { advisor: 'Удирдагч', committee: 'Комисс', head: 'Эрхлэгч' }
const COMMITTEE_LABEL: Record<string, string> = { chair: 'Комиссын дарга', member: 'Комиссын гишүүн', secretary: 'Нарийн бичиг' }

@Controller()
export class NotebookController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Үнэлгээний явц (#6): төсөл бүрийн үнэлэгчид, төлөв, оноо; квор хангасан төслийн тоо. */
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
      const header = ['№', 'Оюутны код', 'Оюутан', 'Сэдэв', 'Удирдагч', ...names, `Оноо /${s.milestone.max_score}`, 'Үнэлэгч', 'Төлөв']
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
          `${p.submitted}/${s.milestone.quorum}`,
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

  /** Үзлэг/хамгаалалтын протокол (#4). project_id өгвөл нэг төсөл; эс бөгөөс хуваарийн дарааллаар бүх төсөл. */
  @Get('milestones/:id/protocol.docx')
  @Roles('head', 'secretary')
  async protocol(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const f = projectQuery.parse(query)
    return asUser(this.db, user, async (q) => {
      const s = await loadStatus(q, parseId(raw))
      if (s.milestone.code === 'review') throw badRequest('Шүүмжид протокол гаргахгүй; шүүмжийн .docx-ийг ашиглана уу.')
      const projects = f.project_id ? s.projects.filter((p) => p.project_id === f.project_id) : s.projects
      if (!projects.length) throw notFound('Төсөл олдсонгүй.')
      const [committee, notes] = await Promise.all([
        q.query<{ full_name: string; role: string; organization: string | null; position: string | null }>(
          `select u.full_name, c.role::text as role, u.organization, u.position from committee_members c join users u on u.id = c.user_id
            where c.milestone_id = $1 order by array_position(array['chair', 'member', 'secretary'], c.role::text), u.full_name`,
          [s.milestone.id],
        ),
        q.query<{ project_id: number; note: string }>(`select project_id, note from protocol_notes where milestone_id = $1 order by created_at`, [s.milestone.id]),
      ])
      const blocks: Block[] = [
        { p: 'САНХҮҮ ЭДИЙН ЗАСГИЙН ИХ СУРГУУЛЬ', bold: true, align: 'center' },
        { p: 'Мэдээллийн систем, менежментийн тэнхим', align: 'center' },
        { gap: true },
        { h: `${s.milestone.name.toUpperCase()}-ИЙН ПРОТОКОЛ` },
        { p: `${s.milestone.year_name} хичээлийн жил${s.milestone.room ? ` · Өрөө: ${s.milestone.room}` : ''}`, align: 'center' },
        { gap: true },
      ]
      if (committee.rows.length) {
        blocks.push({ h: 'Комиссын бүрэлдэхүүн', level: 2 })
        blocks.push({
          table: [['Үүрэг', 'Овог нэр', 'Албан тушаал, байгууллага'], ...committee.rows.map((c) => [COMMITTEE_LABEL[c.role] ?? c.role, c.full_name, [c.position, c.organization].filter(Boolean).join(', ')])],
          widths: [2200, 3200, 4200],
        })
      }
      projects.forEach((p, i) => {
        blocks.push({ h: `${i + 1}. ${p.title}`, level: 2 })
        blocks.push({
          p: [
            `Оюутан: ${p.members.map((m) => `${m.full_name} (${m.student_code})`).join(', ')}`,
            `Удирдагч: ${p.advisor_name ?? '—'}`,
            p.slot ? `Хугацаа: ${fmtTime(p.slot.starts_at)}–${fmtTime(p.slot.ends_at, true)}${p.slot.room ? `, ${p.slot.room}` : ''}` : null,
          ]
            .filter(Boolean)
            .join('\n'),
        })
        blocks.push({
          table: [
            ['Үнэлэгч', 'Үүрэг', `Оноо (хувиар)`, 'Санал, зөвлөмж'],
            ...p.evaluators.map((e) => [
              e.full_name,
              ROLE_LABEL[e.role],
              e.status === 'submitted' && e.total != null && e.max_total ? `${e.total}/${e.max_total} (${Math.round((e.total / e.max_total) * 100)}%)` : 'Үнэлээгүй',
              e.status === 'submitted' ? e.feedback : '',
            ]),
          ],
          widths: [2600, 1400, 1800, 3800],
        })
        blocks.push({ p: `Үзлэгийн оноо: ${p.points ?? '—'} / ${s.milestone.max_score}${p.complete ? '' : ` (квор ${p.submitted}/${s.milestone.quorum})`}`, bold: true })
        const pn = notes.rows.filter((n) => n.project_id === p.project_id).map((n) => n.note)
        blocks.push({ p: `Тэмдэглэл: ${pn.length ? pn.join('\n') : '................................................................................................'}` })
        blocks.push({ gap: true })
      })
      blocks.push({ p: 'Комиссын дарга: ............................ /                          /' })
      blocks.push({ p: 'Нарийн бичиг:   ............................ /                          /' })
      res.setHeader('Content-Type', DOCX)
      res.setHeader('Content-Disposition', attachment(`${s.milestone.name} протокол.docx`, `milestone-${s.milestone.id}-protocol.docx`))
      return new StreamableFile(await docx(blocks))
    })
  }

  /** Шүүмж .docx (#4): шүүмжлэгч, эрхлэгч, нарийн бичиг, удирдагч; гишүүн зөвхөн илгээсний дараа. */
  @Get('reviews/:id/review.docx')
  async reviewDocx(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Res({ passthrough: true }) res: Response) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{
        project_id: number
        status: string
        title: string
        reviewer_name: string
        reviewer_org: string | null
        reviewer_position: string | null
        significance: string
        analysis: string
        weaknesses: string
        conclusion: string
        score_percent: number | null
        submitted_at: string | null
        members: string
        advisor_name: string | null
      }>(
        `select r.project_id, r.status, r.significance, r.analysis, r.weaknesses, r.conclusion, r.score_percent, r.submitted_at, t.title,
                u.full_name as reviewer_name, u.organization as reviewer_org, u.position as reviewer_position, a.full_name as advisor_name,
                coalesce((select string_agg(su.full_name || ' (' || su.student_code || ')', ', ' order by m.is_leader desc)
                            from project_members m join users su on su.id = m.student_id where m.project_id = p.id), '') as members
           from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id
           join users u on u.id = r.reviewer_id left join users a on a.id = p.advisor_id
          where r.id = $1`,
        [id],
      )
      const r = rows[0]
      if (!r) throw notFound('Шүүмж олдсонгүй.')
      const a = await projectAccess(q, user, r.project_id)
      if (!(a.isReviewer || a.isStaff || a.isAdvisor || (a.isMember && r.status === 'submitted'))) throw forbidden()
      const blocks: Block[] = [
        { p: 'САНХҮҮ ЭДИЙН ЗАСГИЙН ИХ СУРГУУЛЬ', bold: true, align: 'center' },
        { p: 'Мэдээллийн систем, менежментийн тэнхим', align: 'center' },
        { gap: true },
        { h: 'ДИПЛОМЫН АЖЛЫН ШҮҮМЖ' },
        { p: [`Сэдэв: ${r.title}`, `Оюутан: ${r.members}`, `Удирдагч: ${r.advisor_name ?? '—'}`].join('\n') },
        { h: '1. Сэдвийн ач холбогдол', level: 2 },
        { p: r.significance || '—' },
        { h: '2. Ажлын агуулга, шинжилгээ', level: 2 },
        { p: r.analysis || '—' },
        { h: '3. Дутагдал, зөвлөмж', level: 2 },
        { p: r.weaknesses || '—' },
        { h: '4. Дүгнэлт', level: 2 },
        { p: r.conclusion || '—' },
        { p: `Үнэлгээ: ${r.score_percent ?? '—'}%`, bold: true },
        { gap: true },
        { p: `Шүүмжлэгч: ${[r.reviewer_position, r.reviewer_org].filter(Boolean).join(', ')}${r.reviewer_position || r.reviewer_org ? ' ' : ''}${r.reviewer_name}` },
        { p: 'Гарын үсэг: ............................' },
        { p: `Огноо: ${r.submitted_at ? fmtTime(r.submitted_at).slice(0, 10) : '....... он ..... сар ..... өдөр'}` },
      ]
      if (r.status !== 'submitted') blocks.unshift({ p: 'НООРОГ — илгээгээгүй', bold: true, align: 'right' })
      res.setHeader('Content-Type', DOCX)
      res.setHeader('Content-Disposition', attachment(`Шүүмж - ${r.title.slice(0, 60)}.docx`, `review-${id}.docx`))
      return new StreamableFile(await docx(blocks))
    })
  }
}

/** Улаанбаатарын цагаар «YYYY-MM-DD HH:mm» (timeOnly бол «HH:mm»). */
function fmtTime(iso: string, timeOnly = false) {
  const s = new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ulaanbaatar', hour12: false }).slice(0, 16)
  return timeOnly ? s.slice(11) : s
}

export async function loadStatus(q: Queryable, milestoneId: number) {
  const m = await q.query<Milestone>(
    `select m.id, m.code::text as code, m.name, m.max_score, case when m.code = 'review' then 1 else m.quorum end as quorum, m.due_date, m.room,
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
       -- нэг хүн олон үүрэгтэй бол удирдагч > комисс > эрхлэгч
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
  const projects: StatusProject[] = rows.map((p) => ({ ...p, complete: p.submitted >= milestone.quorum }))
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
