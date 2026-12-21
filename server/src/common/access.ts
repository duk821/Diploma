// Төсөлд хэн хандах вэ: нэг газарт тодорхойлж, бүх module энийг ашиглана.
import type { Queryable } from '../db/database.js'
import type { AuthUser } from '../auth/auth.guard.js'
import { forbidden, notFound } from './errors.js'

export interface ProjectRow {
  id: number
  topic_id: number
  academic_year_id: number
  advisor_id: number | null
  status: 'draft' | 'submitted' | 'revision_requested' | 'rejected' | 'approved'
  thesis_type: string
  max_members: number
  min_members: number
}

export interface ProjectAccess {
  project: ProjectRow
  isMember: boolean
  isLeader: boolean
  isAdvisor: boolean
  isReviewer: boolean
  isCommittee: boolean
  /** Эрхлэгч, нарийн бичиг: бүх төслийг харна */
  isStaff: boolean
}

/** Төсөл ачаалж хэрэглэгчийн хамаарлыг тодорхойлно. Хамааралгүй бол 403, байхгүй бол 404. */
export async function projectAccess(q: Queryable, user: AuthUser, projectId: number): Promise<ProjectAccess> {
  const { rows } = await q.query<ProjectRow & { member: boolean; leader: boolean; reviewer: boolean; committee: boolean; submitted: boolean }>(
    `select p.id, p.topic_id, p.academic_year_id, p.advisor_id, p.status, t.thesis_type, tt.max_members, tt.min_members,
            exists (select 1 from project_members m where m.project_id = p.id and m.student_id = $2) as member,
            exists (select 1 from project_members m where m.project_id = p.id and m.student_id = $2 and m.is_leader) as leader,
            exists (select 1 from reviews r where r.project_id = p.id and r.reviewer_id = $2) as reviewer,
            exists (select 1 from committee_members c join milestones ms on ms.id = c.milestone_id
                     where ms.academic_year_id = p.academic_year_id and c.user_id = $2) as committee,
            exists (select 1 from submissions s where s.project_id = p.id) as submitted
       from projects p join topics t on t.id = p.topic_id join thesis_types tt on tt.code = t.thesis_type
      where p.id = $1`,
    [projectId, user.id],
  )
  const r = rows[0]
  if (!r) throw notFound('Төсөл олдсонгүй.')
  const a: ProjectAccess = {
    project: r,
    isMember: r.member,
    isLeader: r.leader,
    isAdvisor: r.advisor_id === user.id,
    isReviewer: r.reviewer,
    isCommittee: r.committee,
    isStaff: user.role === 'head' || user.role === 'secretary',
  }
  // Материал илгээсэн төслийг ямар ч багш харж, үнэлж болно (OPEN_EVAL)
  const teacher = (user.role === 'advisor' || user.role === 'reviewer') && r.submitted
  if (!(a.isMember || a.isAdvisor || a.isReviewer || a.isCommittee || a.isStaff || teacher)) throw forbidden()
  return a
}

/** Идэвхтэй улирлын id; байхгүй бол ойлгомжтой алдаа. */
export async function activeYearId(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ id: number }>(`select id from academic_years where is_active`)
  if (!rows[0]) throw notFound('Идэвхтэй хичээлийн жил/улирал тохируулаагүй байна. Нарийн бичигт хандана уу.')
  return rows[0].id
}
