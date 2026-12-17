// Санал асуулга: эрхлэгч улирал бүр төгсөгч оюутан / багш нараас асуулга авч, үр дүнг самбараар харна.
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { activeYearId } from '../common/access.js'
import { badRequest, forbidden, notFound } from '../common/errors.js'
import { parseId } from '../common/validation.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const TEACHER_ROLES = ['advisor', 'reviewer', 'secretary']
type Question = { text: string; kind: 'rating' | 'text' }

const createSchema = z.object({
  title: z.string().trim().min(1, { error: 'Гарчиг оруулна уу.' }).max(200),
  audience: z.enum(['student', 'teacher'], { error: 'Оролцогч сонгоно уу.' }),
  questions: z
    .array(z.object({ text: z.string().trim().min(1, { error: 'Асуулт хоосон байна.' }).max(500), kind: z.enum(['rating', 'text']) }))
    .min(1, { error: 'Дор хаяж нэг асуулт.' })
    .max(30),
})
const openSchema = z.object({ is_open: z.boolean() })
const answerSchema = z.object({ answers: z.array(z.union([z.number(), z.string().max(2000)])).max(30) })

/** Хэрэглэгч энэ асуулгын оролцогч мөн эсэх: оюутан — тухайн улиралд төсөлтэй (төгсөгч) бөгөөд эцсийн хамгаалалт нь дууссан
 *  (хамгаалалтын өдөр өнгөрсөн эсвэл төсөлд нь эцсийн хамгаалалтын оноо гарсан), багш — ментор багш/шүүмжлэгч/нарийн бичиг. */
const ELIGIBLE = `(s.audience = 'student' and u.role = 'student' and exists (select 1 from project_members pm where pm.student_id = u.id and pm.academic_year_id = s.academic_year_id)
    and exists (select 1 from milestones fm where fm.academic_year_id = s.academic_year_id and fm.code = 'final_defense'
                  and (fm.due_date < (now() at time zone 'Asia/Ulaanbaatar')::date
                       or exists (select 1 from v_milestone_scores ms join project_members pm on pm.project_id = ms.project_id
                                   where ms.milestone_id = fm.id and pm.student_id = u.id and ms.points is not null))))
  or (s.audience = 'teacher' and u.role::text = any($T::text[]))`

@Controller('surveys')
export class SurveysController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Эрхлэгч: идэвхтэй улирлын бүх асуулга + хариултын тоо. Бусад: өөрт хамаарах нээлттэй асуулга. */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      if (user.role === 'head') {
        const { rows } = await q.query(
          `select s.id, s.title, s.audience, s.questions, s.is_open, s.created_at,
                  (select count(*)::int from survey_responses r where r.survey_id = s.id) as responses,
                  (select count(*)::int from users u where u.is_active and (${ELIGIBLE.replace('$T', '$2')})) as eligible
             from surveys s where s.academic_year_id = $1 order by s.created_at desc`,
          [year, TEACHER_ROLES],
        )
        return { surveys: rows }
      }
      const { rows } = await q.query(
        `select s.id, s.title, s.audience, s.questions, s.is_open,
                exists (select 1 from survey_responses r where r.survey_id = s.id and r.user_id = u.id) as answered
           from surveys s join users u on u.id = $2
          where s.academic_year_id = $1 and s.is_open and (${ELIGIBLE.replace('$T', '$3')})
          order by s.created_at desc`,
        [year, user.id, TEACHER_ROLES],
      )
      return { surveys: rows }
    })
  }

  @Post()
  @Roles('head')
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = createSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ id: number }>(
        `insert into surveys (academic_year_id, title, audience, questions, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [await activeYearId(q), v.title, v.audience, JSON.stringify(v.questions), user.id],
      )
      return { id: rows[0].id }
    })
  }

  @Patch(':id')
  @Roles('head')
  async setOpen(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = openSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const r = await q.query(`update surveys set is_open = $2 where id = $1 returning id`, [id, v.is_open])
      if (!r.rows[0]) throw notFound()
      return { ok: true }
    })
  }

  /** Хариулт: асуулт бүрт нэг утга (үнэлгээ 1–5, эсвэл текст). Дахин илгээвэл шинэчилнэ. */
  @Put(':id/response')
  @HttpCode(200)
  async answer(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { answers } = answerSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const s = (await q.query<{ questions: Question[]; is_open: boolean; ok: boolean }>(
        `select s.questions, s.is_open, (${ELIGIBLE.replace('$T', '$3')}) as ok from surveys s join users u on u.id = $2 where s.id = $1`,
        [id, user.id, TEACHER_ROLES],
      )).rows[0]
      if (!s) throw notFound()
      if (!s.ok) throw forbidden('Энэ асуулга танд хамаарахгүй.')
      if (!s.is_open) throw badRequest('Асуулга хаагдсан байна.')
      checkAnswers(s.questions, answers)
      await q.query(
        `insert into survey_responses (survey_id, user_id, answers) values ($1, $2, $3)
         on conflict (survey_id, user_id) do update set answers = excluded.answers, created_at = now()`,
        [id, user.id, JSON.stringify(answers)],
      )
      return { ok: true }
    })
  }

  /** Үр дүнгийн самбар: үнэлгээний асуулт бүрийн дундаж ба тархалт, текст хариултууд. */
  @Get(':id/results')
  @Roles('head')
  async results(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    const id = parseId(raw)
    return asUser(this.db, user, async (q) => {
      const s = (await q.query<{ title: string; audience: string; questions: Question[] }>(`select title, audience, questions from surveys where id = $1`, [id])).rows[0]
      if (!s) throw notFound()
      const { rows } = await q.query<{ answers: (number | string)[] }>(`select answers from survey_responses where survey_id = $1`, [id])
      return { title: s.title, audience: s.audience, responses: rows.length, questions: summarize(s.questions, rows.map((r) => r.answers)) }
    })
  }
}

export function checkAnswers(questions: Question[], answers: (number | string)[]) {
  if (answers.length !== questions.length) throw badRequest('Бүх асуултад хариулна уу.')
  questions.forEach((qn, i) => {
    const a = answers[i]
    if (qn.kind === 'rating' ? !(Number.isInteger(a) && (a as number) >= 1 && (a as number) <= 5) : typeof a !== 'string')
      throw badRequest(`${i + 1}-р асуултын хариулт буруу байна.`)
  })
}

export function summarize(questions: Question[], answers: (number | string)[][]) {
  return questions.map((qn, i) => {
    const vals = answers.map((a) => a[i])
    if (qn.kind === 'text') return { ...qn, texts: vals.filter((v): v is string => typeof v === 'string' && v.trim() !== '') }
    const nums = vals.filter((v): v is number => typeof v === 'number')
    const dist = [1, 2, 3, 4, 5].map((n) => nums.filter((v) => v === n).length)
    return { ...qn, avg: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null, dist }
  })
}
