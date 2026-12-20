-- Аль нэг өмнөх үзлэгт босгоос (pass_pct, анхдагч 60%) доош авсан төсөл ДАРААГИЙН БҮХ шатанд орохгүй.
-- Өмнө нь зөвхөн шууд өмнөх шатыг шалгадаг байсан тул I үзлэгт унасан төсөлд III үзлэг нээлттэй үлддэг байв.
-- Оноогүй (хожуу бүртгүүлсэн) шат түгжихгүй; оноог засаад босгод хүрвэл түгжээ өөрөө тайлагдана.

create or replace function project_stage_locked(p_project bigint, p_milestone bigint) returns boolean language sql stable as $$
  select exists (select 1 from project_defense where project_id = p_project and suspended_at is not null)
      or coalesce((
    select case
             when m.code::text = 'final_defense' and d.pre_defense_result is not null then d.pre_defense_result <> 'passed'
             else m.code::text <> 'review' and exists (
               select 1 from v_milestone_scores prev
                where prev.project_id = p_project and prev.code::text <> 'review'
                  and milestone_rank(prev.code) < milestone_rank(m.code)
                  and prev.points < prev.max_score * y.pass_pct / 100.0)
           end
      from milestones m
      join academic_years y on y.id = m.academic_year_id
      left join project_defense d on d.project_id = p_project
     where m.id = p_milestone
  ), false)
$$;
