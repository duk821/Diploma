-- Үе шатны дараалал: I үзлэгт тэнцсэн төсөл II-т, II-т тэнцсэн нь III үзлэгт орно.
-- Тэнцэх = өмнөх үзлэгийн оноо ≥ дээд оноо × pass_pct (project_postponed-тэй ижил босго). Оноогүй бол түгжээтэй.

create function project_stage_locked(p_project bigint, p_milestone bigint) returns boolean language sql stable as $$
  select coalesce((
    select coalesce(prev.points >= prev.max_score * y.pass_pct / 100.0, false) = false
      from milestones m
      join academic_years y on y.id = m.academic_year_id
      join milestones pm on pm.academic_year_id = m.academic_year_id
       and pm.code = case m.code when 'insp2' then 'insp1'::milestone_code when 'insp3' then 'insp2'::milestone_code end
      left join v_milestone_scores prev on prev.project_id = p_project and prev.milestone_id = pm.id
     where m.id = p_milestone
  ), false)
$$;

create function trg_stage_gate() returns trigger language plpgsql as $$
begin
  if project_stage_locked(new.project_id, new.milestone_id) then
    raise exception 'Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт орох боломжгүй' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger evaluations_stage_gate before insert on evaluations for each row execute function trg_stage_gate();
create trigger submissions_stage_gate before insert on submissions for each row execute function trg_stage_gate();
