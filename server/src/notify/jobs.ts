// Цагийн хуваарьт ажил: цаг тутмын сануулга (R1: УБ цагаар), минут тутмын имэйл илгээгч.
// Prod-д scheduler POST /jobs/* -ийг CRON_SECRET-тэй дуудна; локалд main.ts интервалаар дуудна.
import { Controller, Headers, HttpCode, Inject, Injectable, Post } from '@nestjs/common'
import { CONFIG, DATABASE, MAILER } from '../di.js'
import type { Config } from '../config.js'
import { ANONYMOUS, type Database, type Queryable } from '../db/database.js'
import type { Mailer } from '../mail/mailer.js'
import { notFound } from '../common/errors.js'
import { Public } from '../auth/auth.guard.js'
import { notify } from './notify.js'

const TODAY = `(now() at time zone 'Asia/Ulaanbaatar')::date`
const MAX_ATTEMPTS = 5

@Injectable()
export class JobsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Сануулга бүр нэг л удаа (reminder_log). Буцаах: илгээсэн сануулгын тоо. */
  reminders(): Promise<number> {
    return this.db.tx(ANONYMOUS, async (q) => {
      let sent = 0
      const once = async (key: string, ids: number[], n: Parameters<typeof notify>[2]) => {
        const r = await q.query(`insert into reminder_log (key) values ($1) on conflict do nothing returning key`, [key])
        if (r.rows[0]) {
          await notify(q, ids, n)
          sent++
        }
      }
      // Оюутан: материал илгээх хугацаанаас 7, 3, 1 хоногийн өмнө (илгээгээгүй бол)
      const subs = await q.query<{ mid: number; pid: number; uid: number; name: string; n: number }>(
        `select m.id as mid, p.id as pid, pm.student_id as uid, m.name, (m.due_date - ${TODAY}) as n
           from milestones m
           join academic_years y on y.id = m.academic_year_id and y.is_active
           join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
           join project_members pm on pm.project_id = p.id
          where m.code <> 'review' and m.is_open and (m.due_date - ${TODAY}) in (7, 3, 1)
            and not exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id)`,
      )
      for (const r of subs.rows) {
        await once(`sub:${r.mid}:${r.uid}:${r.n}`, [r.uid], { kind: 'reminder', title: `${r.name}: материал илгээх хугацаа ${r.n} хоногийн дараа`, link: '/evaluations' })
      }
      // Шүүмжлэгч: 3 ба 1 хоногийн өмнө, хугацаа хэтэрсэн үед
      const revs = await q.query<{ id: number; uid: number; title: string; n: number }>(
        `select r.id, r.reviewer_id as uid, t.title, (r.due_date - ${TODAY}) as n
           from reviews r join projects p on p.id = r.project_id join topics t on t.id = p.topic_id
           join academic_years y on y.id = p.academic_year_id and y.is_active
          where r.status = 'draft' and r.due_date is not null and ((r.due_date - ${TODAY}) in (3, 1) or r.due_date < ${TODAY})`,
      )
      for (const r of revs.rows) {
        const over = r.n < 0
        await once(`rev:${r.id}:${over ? 'over' : r.n}`, [r.uid], {
          kind: 'reminder',
          title: over ? `Шүүмжийн хугацаа хэтэрсэн: ${r.title}` : `Шүүмж илгээх хугацаа ${r.n} хоногийн дараа: ${r.title}`,
          link: '/reviews',
        })
      }
      // Ментор багшийн тодорхойлолт: жинхэнэ хамгаалалтаас 5 ба 3 хоногийн өмнө
      const refs = await q.query<{ pid: number; uid: number; title: string; n: number }>(
        `select p.id as pid, p.advisor_id as uid, t.title, (m.due_date - ${TODAY}) as n
           from milestones m
           join academic_years y on y.id = m.academic_year_id and y.is_active
           join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved' and p.advisor_id is not null
           join topics t on t.id = p.topic_id
           left join project_defense d on d.project_id = p.id
          where m.code = 'final_defense' and (m.due_date - ${TODAY}) in (5, 3) and d.reference_at is null`,
      )
      for (const r of refs.rows) {
        await once(`ref:${r.pid}:${r.n}`, [r.uid], { kind: 'reminder', title: `Ментор багшийн тодорхойлолт ${r.n} хоногийн дотор: ${r.title}`, link: `/projects/${r.pid}` })
      }
      return sent
    })
  }

  /** Дарааллыг илгээнэ. Буцаах: { sent, failed, skipped }. */
  email(): Promise<{ sent: number; failed: number; skipped: number }> {
    return this.db.tx(ANONYMOUS, async (q: Queryable) => {
      const out = { sent: 0, failed: 0, skipped: 0 }
      await q.query(`update email_outbox set status = 'skipped', last_error = 'хуучирсан (48 цаг)' where status = 'pending' and created_at < now() - interval '48 hours'`)
      await q.query(`update email_outbox set status = 'skipped', last_error = 'example.com' where status = 'pending' and lower(to_email) like '%@example.com'`)
      const { rows } = await q.query<{ id: number; to_email: string; subject: string; body: string; link: string | null; attempts: number }>(
        `select id, to_email, subject, body, link, attempts from email_outbox where status = 'pending' order by id limit 50 for update skip locked`,
      )
      for (const m of rows) {
        try {
          const text = [m.body, m.link ? `${this.config.appUrl}${m.link}` : '', '— ДТЯУС'].filter(Boolean).join('\n\n')
          await this.mailer.send({ to: m.to_email, subject: `ДТЯУС: ${m.subject}`, text })
          await q.query(`update email_outbox set status = 'sent', sent_at = now(), attempts = attempts + 1 where id = $1`, [m.id])
          out.sent++
        } catch (e) {
          const failed = m.attempts + 1 >= MAX_ATTEMPTS
          await q.query(`update email_outbox set attempts = attempts + 1, last_error = $2, status = $3 where id = $1`, [m.id, String((e as Error).message).slice(0, 500), failed ? 'failed' : 'pending'])
          if (failed) out.failed++
        }
      }
      const sk = await q.query<{ n: number }>(`select count(*)::int as n from email_outbox where status = 'skipped'`)
      out.skipped = sk.rows[0].n
      return out
    })
  }
}

@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private check(secret: string | undefined) {
    // Нууц тохируулаагүй эсвэл таарахгүй бол endpoint байхгүй мэт (404)
    if (!this.config.cronSecret || secret !== this.config.cronSecret) throw notFound('Олдсонгүй.')
  }

  @Public()
  @Post('reminders')
  @HttpCode(200)
  async reminders(@Headers('x-cron-secret') secret?: string) {
    this.check(secret)
    return { sent: await this.jobs.reminders() }
  }

  @Public()
  @Post('email')
  @HttpCode(200)
  async email(@Headers('x-cron-secret') secret?: string) {
    this.check(secret)
    return this.jobs.email()
  }
}
