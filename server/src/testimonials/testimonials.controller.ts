// Оюутны сэтгэгдэл, доод курсийнханд өгөх зөвлөмж: оюутан бичнэ (засвал дахин хянагдана), тэнхим нийтэлнэ, нүүрэнд харагдана.
import { Body, Controller, Get, Inject, Param, Patch, Put } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { activeYearId } from '../common/access.js'
import { forbidden, notFound } from '../common/errors.js'
import { parseId } from '../common/validation.js'
import { ANONYMOUS } from '../db/database.js'
import { asUser, CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js'
import { MANAGERS } from '../catalog/topics.controller.js'
import { shortName } from '../defense/protocol.js'

const writeSchema = z.object({
  body: z.string({ error: 'Сэтгэгдлээ бичнэ үү.' }).trim().min(10, { error: 'Хамгийн багадаа 10 тэмдэгт.' }).max(1500),
  advice: z.string().trim().max(1500).default(''),
})
const publishSchema = z.object({ is_published: z.boolean() })

const SELECT = `
  select t.student_id, t.academic_year_id, t.body, t.advice, t.is_published, t.updated_at, u.full_name, y.name as year_name,
         (select tp.title from project_members pm join projects p on p.id = pm.project_id join topics tp on tp.id = p.topic_id
           where pm.student_id = t.student_id and pm.academic_year_id = t.academic_year_id limit 1) as topic
    from testimonials t join users u on u.id = t.student_id join academic_years y on y.id = t.academic_year_id`

@Controller('testimonials')
export class TestimonialsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Нийтэд: нийтлэгдсэн сэтгэгдлүүд (нэр товчилсон). */
  @Public()
  @Get('public')
  async published() {
    const { rows } = await this.db.tx(ANONYMOUS, (q) =>
      q.query<{ full_name: string; body: string; advice: string; topic: string | null; year_name: string; updated_at: string }>(
        `${SELECT} where t.is_published order by t.updated_at desc limit 12`,
      ),
    )
    return { testimonials: rows.map((r) => ({ name: shortName(r.full_name), body: r.body, advice: r.advice, topic: r.topic, year_name: r.year_name })) }
  }

  @Get('mine')
  @Roles('student')
  async mine(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, async (q) => q.query(`${SELECT} where t.student_id = $1 and t.academic_year_id = $2`, [user.id, await activeYearId(q)]))
    return { testimonial: rows[0] ?? null }
  }

  /** Оюутан (тухайн улиралд төсөлтэй) бичиж/засна; засвар бүр нийтлэлийг цуцалж дахин хянуулна. */
  @Put('mine')
  @Roles('student')
  async write(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = writeSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const year = await activeYearId(q)
      const m = await q.query(`select 1 from project_members where student_id = $1 and academic_year_id = $2`, [user.id, year])
      if (!m.rows[0]) throw forbidden('Төсөлтэй төгсөгч оюутан сэтгэгдэл бичнэ.')
      await q.query(
        `insert into testimonials (student_id, academic_year_id, body, advice) values ($1, $2, $3, $4)
         on conflict (student_id, academic_year_id) do update set body = excluded.body, advice = excluded.advice, is_published = false, updated_at = now()`,
        [user.id, year, v.body, v.advice],
      )
    })
    return this.mine(user)
  }

  @Get()
  @Roles(...MANAGERS)
  async list(@CurrentUser() user: AuthUser) {
    const { rows } = await asUser(this.db, user, async (q) => q.query(`${SELECT} where t.academic_year_id = $1 order by t.is_published, t.updated_at desc`, [await activeYearId(q)]))
    return { testimonials: rows }
  }

  @Patch(':studentId')
  @Roles(...MANAGERS)
  async publish(@CurrentUser() user: AuthUser, @Param('studentId') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { is_published } = publishSchema.parse(body)
    await asUser(this.db, user, async (q) => {
      const r = await q.query(`update testimonials set is_published = $1 where student_id = $2 and academic_year_id = $3 returning student_id`, [is_published, id, await activeYearId(q)])
      if (!r.rows[0]) throw notFound('Сэтгэгдэл олдсонгүй.')
    })
    return this.list(user)
  }
}
