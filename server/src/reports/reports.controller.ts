// Онооны нэгтгэл (эрхлэгч, нарийн бичиг): батлагдсан төсөл бүрийн milestone-ийн оноо, нийт, дутуу.
import { Controller, Get, Header, Inject, Query } from '@nestjs/common'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { activeYearId } from '../common/access.js'
import { toCsv } from '../common/csv.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'

const query = z.object({ year_id: z.coerce.number().int().positive().optional() })

interface Row {
  project_id: number
  title: string
  thesis_type_name: string
  advisor_name: string | null
  members: string
  scores: { code: string; name: string; max_score: number; points: number | null }[]
  total_points: number
  max_points: number
  missing_count: number
}

@Controller('reports')
@Roles('head', 'secretary')
export class ReportsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('scores')
  async scores(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    return { rows: await this.load(user, raw) }
  }

  @Get('scores.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="scores.csv"')
  async csv(@CurrentUser() user: AuthUser, @Query() raw: unknown) {
    const rows = await this.load(user, raw)
    const milestones = rows[0]?.scores ?? []
    const header = ['Сэдэв', 'Төрөл', 'Оюутан', 'Удирдагч', ...milestones.map((m) => `${m.name} (${m.max_score})`), 'Нийт', 'Дутуу']
    const lines = rows.map((r) => [r.title, r.thesis_type_name, r.members, r.advisor_name, ...r.scores.map((s) => s.points), r.total_points, r.missing_count])
    return toCsv([header, ...lines])
  }

  private async load(user: AuthUser, raw: unknown): Promise<Row[]> {
    const f = query.parse(raw)
    const { rows } = await asUser(this.db, user, async (q) =>
      q.query<Row>(
        `select p.id as project_id, t.title, tt.name as thesis_type_name, a.full_name as advisor_name,
                coalesce((select string_agg(u.full_name || ' (' || u.student_code || ')', ', ' order by m.is_leader desc)
                            from project_members m join users u on u.id = m.student_id where m.project_id = p.id), '') as members,
                (select json_agg(json_build_object('code', s.code, 'name', s.name, 'max_score', s.max_score, 'points', s.points) order by s.sort_order)
                   from v_milestone_scores s where s.project_id = p.id) as scores,
                pt.total_points, pt.max_points, pt.missing_count
           from projects p
           join topics t on t.id = p.topic_id
           join thesis_types tt on tt.code = t.thesis_type
           left join users a on a.id = p.advisor_id
           left join v_project_totals pt on pt.project_id = p.id
          where p.academic_year_id = $1 and p.status = 'approved'
          order by t.title`,
        [f.year_id ?? (await activeYearId(q))],
      ),
    )
    return rows.map((r) => ({ ...r, scores: r.scores ?? [] }))
  }
}
