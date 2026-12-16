-- Явцын үзлэгийн тоог нарийн бичиг улирал бүр 2–4 болгож тохируулна (IV үзлэг нэмэгдэнэ).
-- Урьдчилсан, жинхэнэ хамгаалалт тус бүр яг 1 (milestones_uk). Шатны түгжээ «өмнөх байгаа үе шат»-аар тооцогдоно.
-- Шинэ enum утгыг энэ транзакцид ашиглах боломжгүй тул доор зөвхөн code::text-ээр харьцуулна.

alter type milestone_code add value if not exists 'insp4' after 'insp3';

create or replace function milestone_rank(c milestone_code) returns int language sql immutable as $$
  select case c::text when 'insp1' then 1 when 'insp2' then 2 when 'insp3' then 3 when 'insp4' then 4
                      when 'pre_defense' then 5 when 'review' then 6 when 'final_defense' then 7 end
$$;

-- Дэлгэцийн дараалал rank-тай ижил (IV үзлэг урьдчилсан хамгаалалтын өмнө орно)
update milestones set sort_order = milestone_rank(code);

create or replace function project_stage_locked(p_project bigint, p_milestone bigint) returns boolean language sql stable as $$
  select exists (select 1 from project_defense where project_id = p_project and suspended_at is not null)
      or coalesce((
    select case
             when m.code::text = 'final_defense' and d.pre_defense_result is not null then d.pre_defense_result <> 'passed'
             when prev.points is null then false
             else prev.points < prev.max_score * y.pass_pct / 100.0
           end
      from milestones m
      join academic_years y on y.id = m.academic_year_id
      join milestones pm on pm.id = (
             select x.id from milestones x
              where x.academic_year_id = m.academic_year_id and x.code::text <> 'review' and m.code::text <> 'review'
                and milestone_rank(x.code) < milestone_rank(m.code)
              order by milestone_rank(x.code) desc limit 1)
      left join v_milestone_scores prev on prev.project_id = p_project and prev.milestone_id = pm.id
      left join project_defense d on d.project_id = p_project
     where m.id = p_milestone
  ), false)
$$;
