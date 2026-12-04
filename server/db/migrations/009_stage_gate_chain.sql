-- Бүх үе шат өмнөхөөсөө хамаарна: I → II → III → урьдчилсан хамгаалалт → жинхэнэ хамгаалалт.
-- Өмнөх шатанд тэнцсэн (оноо ≥ дээд оноо × pass_pct) төсөл л дараагийн шатанд материал илгээж, үнэлэгдэнэ.
-- Жинхэнэ хамгаалалтад урьдчилсан хамгаалалтын тэнхимийн шийдвэр (project_defense) онооноос давуу.

create or replace function project_stage_locked(p_project bigint, p_milestone bigint) returns boolean language sql stable as $$
  select coalesce((
    select case
             when m.code = 'final_defense' and d.pre_defense_result is not null then d.pre_defense_result <> 'passed'
             else coalesce(prev.points >= prev.max_score * y.pass_pct / 100.0, false) = false
           end
      from milestones m
      join academic_years y on y.id = m.academic_year_id
      join milestones pm on pm.academic_year_id = m.academic_year_id
       and pm.code = case m.code
                       when 'insp2' then 'insp1'::milestone_code
                       when 'insp3' then 'insp2'::milestone_code
                       when 'pre_defense' then 'insp3'::milestone_code
                       when 'final_defense' then 'pre_defense'::milestone_code
                     end
      left join v_milestone_scores prev on prev.project_id = p_project and prev.milestone_id = pm.id
      left join project_defense d on d.project_id = p_project
     where m.id = p_milestone
  ), false)
$$;
