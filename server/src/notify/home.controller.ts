// Нүүр (4.2): эрхээс хамаарах тоон карт, явц, шийдвэрлэх ажил. Мэдэгдлийн хонх.
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database, Queryable } from '../db/database.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { loadTaskBoard } from './task-board.js'

const readSchema = z.object({ ids: z.array(z.coerce.number().int().positive()).max(200).optional() })
type Tone = 'accent' | 'red' | 'brand'
interface Todo {
  tone: Tone
  text: string
  href: string
}
const TODAY = `(now() at time zone 'Asia/Ulaanbaatar')::date`

@Controller()
export class HomeController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('task-board')
  @Roles('head', 'secretary')
  taskBoard(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, (q) => loadTaskBoard(q, user.full_name))
  }

  @Get('notifications')
  async notifications(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, (q) => this.loadNotifications(q, user.id))
  }

  /** ids өгөхгүй бол бүгдийг уншсан болгоно. */
  @Post('notifications/read')
  @HttpCode(200)
  async read(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { ids } = readSchema.parse(body ?? {})
    return asUser(this.db, user, async (q) => {
      if (ids?.length) await q.query(`update notifications set read_at = now() where user_id = $1 and read_at is null and id in (select jsonb_array_elements_text($2::jsonb)::bigint)`, [user.id, JSON.stringify(ids)])
      else await q.query(`update notifications set read_at = now() where user_id = $1 and read_at is null`, [user.id])
      return this.loadNotifications(q, user.id)
    })
  }

  @Get('dashboard')
  async dashboard(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, async (q) => {
      const y = await q.query<{ id: number; name: string; semester: number; grade_status: string }>(`select id, name, semester, grade_status from academic_years where is_active`)
      const year = y.rows[0] ?? null
      if (!year) return { year: null, stats: [], progress: [], todo: [{ tone: 'red', text: 'Идэвхтэй улирал тохируулаагүй байна', href: '/settings' }] }
      return { year, ...(user.role === 'student' ? await this.student(q, user, year.id) : await this.staff(q, user, year.id, year.grade_status)) }
    })
  }

  private async loadNotifications(q: Queryable, uid: number) {
    const [items, unread] = await Promise.all([
      q.query(`select id, kind, title, body, link, read_at, created_at from notifications where user_id = $1 order by created_at desc limit 30`, [uid]),
      q.query<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and read_at is null`, [uid]),
    ])
    return { unread: unread.rows[0].n, notifications: items.rows }
  }

  private async staff(q: Queryable, user: AuthUser, year: number, gradeStatus: string) {
    const { rows } = await q.query<Record<string, number>>(
      `select (select count(*)::int from users where role = 'student' and is_active) as students,
              (select count(distinct pm.student_id)::int from project_members pm join projects p on p.id = pm.project_id
                where p.academic_year_id = $1 and p.status <> 'draft') as registered,
              (select count(distinct pm.student_id)::int from project_members pm join projects p on p.id = pm.project_id
                where p.academic_year_id = $1 and p.status = 'approved') as approved_students,
              (select count(*)::int from projects where academic_year_id = $1 and status = 'submitted') as pending_projects,
              (select count(*)::int from topics where academic_year_id = $1 and status = 'proposed') as proposed_topics,
              (select count(*)::int from registrations where academic_year_id = $1 and status = 'submitted') as pending_regs,
              (select count(*)::int from users u where u.role = 'student' and u.is_active
                and not exists (select 1 from registrations r where r.student_id = u.id and r.academic_year_id = $1)) as no_reg,
              (select count(*)::int from projects p join milestones m on m.academic_year_id = p.academic_year_id
                where p.academic_year_id = $1 and p.status = 'approved' and m.code <> 'review' and m.is_open
                  and exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id)
                  and ($3 = 'head' or p.advisor_id = $2 or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $2))
                  and not exists (select 1 from evaluations e where e.project_id = p.id and e.milestone_id = m.id and e.evaluator_id = $2 and e.status = 'submitted')) as my_evals,
              (select count(*)::int from project_plans pl join projects p on p.id = pl.project_id
                where p.academic_year_id = $1 and p.advisor_id = $2 and pl.status = 'submitted') as my_plans,
              (select count(*)::int from reviews r join projects p on p.id = r.project_id
                where p.academic_year_id = $1 and r.reviewer_id = $2 and r.status = 'draft') as my_reviews`,
      [year, user.id, user.role],
    )
    const c = rows[0]
    // Одоогийн үзлэг: хугацаа нь болоогүй хамгийн ойрын нь, бүгд өнгөрсөн бол сүүлийнх
    const cur = (await q.query<{ name: string; projects: number; submitted: number; mine: number; mine_done: number; evaluated: number }>(
      `with m as (select id, name from milestones where academic_year_id = $1 and code <> 'review' and due_date is not null
                   order by (due_date >= current_date) desc, case when due_date >= current_date then due_date end, due_date desc limit 1),
            p as (select * from projects where academic_year_id = $1 and status = 'approved')
       select m.name,
              (select count(*)::int from p) as projects,
              (select count(*)::int from p where exists (select 1 from submissions s where s.project_id = p.id and s.milestone_id = m.id)) as submitted,
              (select count(*)::int from p where $3 = 'head' or p.advisor_id = $2 or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $2)) as mine,
              (select count(*)::int from p where ($3 = 'head' or p.advisor_id = $2 or exists (select 1 from committee_members c where c.milestone_id = m.id and c.user_id = $2))
                 and exists (select 1 from evaluations e where e.project_id = p.id and e.milestone_id = m.id and e.evaluator_id = $2 and e.status = 'submitted')) as mine_done,
              (select count(*)::int from p where exists (select 1 from evaluations e where e.project_id = p.id and e.milestone_id = m.id and e.status = 'submitted')) as evaluated
         from m`,
      [year, user.id, user.role],
    )).rows[0]
    const manager = user.role === 'head' || user.role === 'secretary'
    const todo: Todo[] = []
    const add = (n: number, tone: Tone, text: string, href: string) => n > 0 && todo.push({ tone, text: `${n} ${text}`, href })
    if (manager) {
      add(c.pending_projects, 'accent', 'сэдвийн хүсэлт батлагдахыг хүлээж байна', '/topics')
      add(c.proposed_topics, 'brand', 'сэдэв хэлэлцүүлэгт байна', '/topics')
      add(c.students - c.registered, 'red', 'оюутан сэдэв сонгоогүй', '/projects?status=all')
      add(c.pending_regs, 'accent', 'төгсөгчийн бүртгэл шалгуулахаар ирсэн', '/registry')
      add(c.no_reg, 'red', 'оюутан төгсөгчийн бүртгэлээ бөглөөгүй', '/registry')
      if (user.role === 'head' && gradeStatus === 'checked') todo.push({ tone: 'accent', text: 'Нарийн бичиг тулгасан дүн батлахыг хүлээж байна', href: '/final-report' })
    }
    if (user.role === 'dept_assistant') todo.push({ tone: 'brand', text: 'Эцсийн хамгаалалтын протокол хөтлөх', href: '/protocol' })
    add(c.my_evals, 'accent', 'үнэлгээ хийх ажил хүлээгдэж байна', '/evaluations')
    add(c.my_plans, 'accent', 'ажлын төлөвлөгөө батлуулахаар ирсэн', '/projects?status=approved')
    add(c.my_reviews, 'red', 'шүүмж бичигдээгүй байна', '/reviews')
    return {
      // Оюутны тоо, батлагдсан нь доорх картуудын «/N»-д давхардаж байсан тул зөвхөн картууд
      stats: [],
      progress: [
        { label: 'Бүртгүүлсэн', value: c.registered, total: c.students, href: manager ? '/projects?status=all' : '/topics' },
        { label: 'Сэдэв батлагдсан', value: c.approved_students, total: c.students, href: '/projects?status=approved' },
        // Одоогийн үзлэгийн явц: материал илгээсэн төсөл, үнэлгээ (өөрт ногдсон байвал өөрийнх, үгүй бол нийт)
        ...(cur
          ? [
              { label: `${cur.name} · материал илгээсэн`, value: cur.submitted, total: cur.projects, href: '/evaluations' },
              cur.mine
                ? { label: `${cur.name} · миний үнэлгээ`, value: cur.mine_done, total: cur.mine, href: '/evaluations' }
                : { label: `${cur.name} · үнэлэгдсэн`, value: cur.evaluated, total: cur.projects, href: '/evaluations' },
            ]
          : []),
      ],
      todo,
    }
  }

  private async student(q: Queryable, user: AuthUser, year: number) {
    const p = await q.query<{ id: number; status: string; total: number | null; max: number | null; postponed: boolean; plan: string | null }>(
      `select p.id, p.status, t.total_points as total, t.max_points as max, project_postponed(p.id) as postponed, pl.status as plan
         from projects p join project_members pm on pm.project_id = p.id
         left join v_project_totals t on t.project_id = p.id left join project_plans pl on pl.project_id = p.id
        where pm.student_id = $1 and p.academic_year_id = $2`,
      [user.id, year],
    )
    const pr = p.rows[0]
    const todo: Todo[] = []
    const reg = await q.query<{ status: string; sa: boolean }>(
      `select r.status, exists (select 1 from self_assessments s where s.student_id = $1 and s.academic_year_id = $2) as sa
         from (select 1) x left join registrations r on r.student_id = $1 and r.academic_year_id = $2`,
      [user.id, year],
    )
    const rg = reg.rows[0]
    if (!rg.sa) todo.push({ tone: 'red', text: 'Өөрийн үнэлгээгээ бөглөнө үү (кредит, ҮГД, нэгдсэн шалгалт)', href: '/profile' })
    if (!rg.status) todo.push({ tone: 'red', text: 'Профайлдаа бүртгэлийн мэдээллээ бөглөнө үү', href: '/profile' })
    else if (rg.status === 'returned') todo.push({ tone: 'red', text: 'Төгсөгчийн бүртгэл буцаагдсан: засаад дахин илгээнэ үү', href: '/profile' })
    if (!pr) todo.push({ tone: 'red', text: 'Та энэ улиралд сэдэв сонгоогүй байна', href: '/topics' })
    else if (pr.status === 'revision_requested' || pr.status === 'rejected') todo.push({ tone: 'red', text: 'Тэнхим сэдвийн хүсэлтэд засвар хүссэн', href: '/my-project' })
    let submissions = 0
    if (pr?.status === 'approved') {
      if (pr.postponed) todo.push({ tone: 'red', text: 'Төгсөлт хойшилсон (төсөл түтгэлзсэн эсвэл урьдчилсан хамгаалалтад тэнцээгүй)', href: '/my-project' })
      if (!pr.plan || pr.plan === 'draft' || pr.plan === 'returned') todo.push({ tone: 'accent', text: pr.plan === 'returned' ? 'Ажлын төлөвлөгөө буцаагдсан' : 'Ажлын төлөвлөгөөгөө илгээнэ үү', href: '/my-project' })
      const next = await q.query<{ name: string; n: number }>(
        `select m.name, (m.due_date - ${TODAY}) as n from milestones m
          where m.academic_year_id = $1 and m.code <> 'review' and m.is_open and m.due_date >= ${TODAY}
            and not exists (select 1 from submissions s where s.project_id = $2 and s.milestone_id = m.id)
          order by m.due_date limit 1`,
        [year, pr.id],
      )
      if (next.rows[0]) todo.push({ tone: next.rows[0].n <= 3 ? 'red' : 'brand', text: `${next.rows[0].name}: материал илгээх хүртэл ${next.rows[0].n} хоног`, href: '/evaluations' })
      submissions = (await q.query<{ n: number }>(`select count(*)::int as n from submissions where project_id = $1`, [pr.id])).rows[0].n
    }
    const status = { draft: 'Ноорог', submitted: 'Хянагдаж байна', revision_requested: 'Засвар хүссэн', rejected: 'Татгалзсан', approved: 'Батлагдсан' }[pr?.status ?? ''] ?? 'Сонгоогүй'
    return {
      stats: [
        { label: 'Сэдэв', value: status },
        { label: 'Нийт оноо', value: pr?.total ?? 0, max: pr?.max ?? null },
        { label: 'Илгээсэн материал', value: submissions },
      ],
      progress: [],
      todo,
    }
  }
}
