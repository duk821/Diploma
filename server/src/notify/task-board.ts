import type { Queryable } from '../db/database.js'

const TODAY = `(now() at time zone 'Asia/Ulaanbaatar')::date`

export async function loadTaskBoard(q: Queryable, manager: string) {
  const { rows: [year] } = await q.query<{ id: number; name: string; grade_status: string }>(
    `select id, name, grade_status from academic_years where is_active`,
  )
  if (!year) return null
  const [summary, milestones, projects, reviewers, workload] = await Promise.all([
    q.query<{ topics: number; students: number; selected: number; pending: number; grades: number; graded: number }>(
      `select (select count(*)::int from topics where academic_year_id = $1 and status in ('open', 'taken', 'closed')) as topics,
              (select count(*)::int from users where role = 'student' and is_active) as students,
              (select count(*)::int from project_members pm join projects p on p.id = pm.project_id
                join users u on u.id = pm.student_id and u.is_active where p.academic_year_id = $1 and p.status = 'approved') as selected,
              (select count(*)::int from projects where academic_year_id = $1 and status in ('submitted', 'revision_requested')) as pending,
              (select count(*)::int from v_student_grades where academic_year_id = $1 and not postponed) as grades,
              (select count(*)::int from v_student_grades where academic_year_id = $1 and final_points is not null) as graded`, [year.id]),
    q.query<{ id: number; code: string; name: string; dated: boolean; quorum: number; committee: number; rubrics: boolean; eligible: number; scheduled: number; elapsed: number; protocols: number; evaluated: number; short: number }>(
      `select m.id, m.code, m.name, m.due_date is not null as dated, m.quorum,
              (select count(*)::int from committee_members cm where cm.milestone_id = m.id) as committee,
              exists (select 1 from criteria c join rubric_levels l on l.criterion_id = c.id where c.milestone_id = m.id)
                and not exists (select 1 from criteria c where c.milestone_id = m.id
                  and not exists (select 1 from rubric_levels l where l.criterion_id = c.id)) as rubrics,
              count(p.id)::int as eligible, count(sl.project_id)::int as scheduled,
              count(p.id) filter (where clock.elapsed)::int as elapsed,
              count(p.id) filter (where clock.elapsed and exists (select 1 from protocol_notes n where n.milestone_id = m.id and n.project_id = p.id))::int as protocols,
              count(p.id) filter (where s.evaluator_count > 0)::int as evaluated,
              count(p.id) filter (where clock.elapsed and coalesce(s.evaluator_count, 0) < m.quorum)::int as short
         from milestones m left join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
          and (m.code <> 'final_defense' or not project_postponed(p.id))
         left join v_milestone_scores s on s.project_id = p.id and s.milestone_id = m.id
         left join schedule_slots sl on sl.milestone_id = m.id and sl.project_id = p.id
         cross join lateral (select coalesce(sl.ends_at < now(), m.due_date < ${TODAY}, false) as elapsed) clock
        where m.academic_year_id = $1 group by m.id order by m.sort_order`, [year.id]),
    q.query<{ id: number; title: string; advisor_id: number | null; planned: boolean; decided: boolean; passed: boolean; reviewer_id: number | null; reviewed: boolean; reference: boolean; documents: boolean; review_deadline: string | null; review_timing: 'on_time' | 'late' | 'missing' | 'unscheduled' }>(
      `select p.id, t.title, p.advisor_id, coalesce(pl.status = 'approved', false) as planned,
              d.pre_defense_result is not null as decided,
              coalesce(d.pre_defense_result = 'passed', pre.points >= pre.max_score * y.pass_pct / 100.0, false) as passed,
              r.reviewer_id, coalesce(r.status = 'submitted', false) as reviewed, d.reference_at is not null as reference,
              d.hardcopy_at is not null and d.plagiarism_pct is not null as documents,
              deadline.day::text as review_deadline,
              case when deadline.day is null then 'unscheduled'
                   when r.status is distinct from 'submitted' or r.submitted_at is null then 'missing'
                   when (r.submitted_at at time zone 'Asia/Ulaanbaatar')::date <= deadline.day then 'on_time'
                   else 'late' end as review_timing
         from projects p join topics t on t.id = p.topic_id join academic_years y on y.id = p.academic_year_id
         left join project_plans pl on pl.project_id = p.id left join project_defense d on d.project_id = p.id
         left join v_milestone_scores pre on pre.project_id = p.id and pre.code = 'pre_defense'
         left join reviews r on r.project_id = p.id
         left join milestones fm on fm.academic_year_id = p.academic_year_id and fm.code = 'final_defense'
         left join schedule_slots fs on fs.milestone_id = fm.id and fs.project_id = p.id
         cross join lateral (select (fs.starts_at at time zone 'Asia/Ulaanbaatar')::date - 3 as day) deadline
        where p.academic_year_id = $1 and p.status = 'approved' order by p.id`, [year.id]),
    q.query<{ id: number; full_name: string }>(`select id, full_name from users where is_active and role in ('advisor', 'head') order by full_name, id`),
    q.query<{ id: number; full_name: string; minutes: number; scheduled: number; unscheduled: number }>(
      // A submitted evaluation records participation. A missing slot contributes no inferred time.
      `select u.id, u.full_name, coalesce(round(sum(extract(epoch from sl.ends_at - sl.starts_at)) / 60), 0)::int as minutes,
              count(sl.project_id)::int as scheduled, count(*) filter (where sl.project_id is null)::int as unscheduled
         from evaluations e join users u on u.id = e.evaluator_id
         join projects p on p.id = e.project_id and p.status = 'approved'
         join milestones m on m.id = e.milestone_id and m.code <> 'review'
         left join schedule_slots sl on sl.project_id = e.project_id and sl.milestone_id = e.milestone_id
        where e.status = 'submitted' and p.academic_year_id = $1 and (sl.project_id is null or sl.ends_at <= now())
        group by u.id, u.full_name order by u.full_name, u.id`, [year.id]),
  ])
  const loads = new Map<number, number>()
  for (const { reviewer_id } of projects.rows) {
    if (reviewer_id !== null) loads.set(reviewer_id, (loads.get(reviewer_id) ?? 0) + 1)
  }
  const passed = projects.rows.filter((p) => p.passed)
  const suggestions = passed.filter((p) => p.reviewer_id === null).map((p) => {
    const reviewer = reviewers.rows.filter((u) => u.id !== p.advisor_id)
      .sort((a, b) => (loads.get(a.id) ?? 0) - (loads.get(b.id) ?? 0))[0]
    if (reviewer) loads.set(reviewer.id, (loads.get(reviewer.id) ?? 0) + 1)
    return { id: p.id, title: p.title, reviewer: reviewer ?? null }
  })
  return { manager, year, summary: summary.rows[0], milestones: milestones.rows, projects: projects.rows, suggestions, workload: workload.rows }
}
