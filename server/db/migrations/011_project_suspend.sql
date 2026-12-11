-- Аль ч үзлэгт багш нар зөвлөлдөж шаардлага хангаагүй гэж үзвэл тэнхим төслийг түтгэлзүүлнэ.
-- Түтгэлзсэн төсөл «Хойшилсон» болж, дараагийн бүх шатанд материал илгээх, үнэлүүлэх боломжгүй.

alter table project_defense
  add column suspended_at     timestamptz,
  add column suspended_by     bigint references users (id),
  add column suspended_reason text;

create or replace function project_postponed(p_project bigint) returns boolean language sql stable as $$
  select coalesce(d.suspended_at is not null, false)
      or coalesce(d.pre_defense_result = 'failed', pre.points < pre.max_score * y.pass_pct / 100.0, false)
    from projects p
    join academic_years y on y.id = p.academic_year_id
    left join project_defense d on d.project_id = p.id
    left join v_milestone_scores pre on pre.project_id = p.id and pre.code = 'pre_defense'
   where p.id = p_project
$$;

create or replace function project_stage_locked(p_project bigint, p_milestone bigint) returns boolean language sql stable as $$
  select exists (select 1 from project_defense where project_id = p_project and suspended_at is not null)
      or coalesce((
    select case
             when m.code = 'final_defense' and d.pre_defense_result is not null then d.pre_defense_result <> 'passed'
             when prev.points is null then false
             else prev.points < prev.max_score * y.pass_pct / 100.0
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

create or replace function trg_stage_gate() returns trigger language plpgsql as $$
begin
  if exists (select 1 from project_defense where project_id = new.project_id and suspended_at is not null) then
    raise exception 'Төсөл түтгэлзсэн тул материал илгээх, үнэлэх боломжгүй' using errcode = '23514';
  end if;
  if project_stage_locked(new.project_id, new.milestone_id) then
    raise exception 'Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт орох боломжгүй' using errcode = '23514';
  end if;
  return new;
end $$;
