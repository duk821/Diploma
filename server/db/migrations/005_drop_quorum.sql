-- Квор (milestones.quorum) хасна: оноо тооцоололд нөлөөлдөггүй, зөвхөн мэдээлэл байсан.
-- View-ийн баганыг replace-ээр хасах боломжгүй тул хамааралтай view-үүдийг дахин үүсгэнэ.

drop view v_student_grades;
drop view v_project_totals;
drop view v_milestone_scores;

create view v_milestone_scores as
select p.id   as project_id,
       m.id   as milestone_id,
       m.code,
       m.name,
       m.sort_order,
       m.max_score,
       case when m.code = 'review' then
              (select round(r.score_percent / 100 * m.max_score, 2)
                 from reviews r where r.project_id = p.id and r.status = 'submitted')
            else
              (select round(avg(et.total / et.max_total) * m.max_score, 2)
                 from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id)
       end    as points,
       case when m.code = 'review' then
              (select count(*) from reviews r where r.project_id = p.id and r.status = 'submitted')
            else
              (select count(*) from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id)
       end::int as evaluator_count,
       -- Зөрүү: (хамгийн их − хамгийн бага) үнэлгээний харьцаа, хувиар (logic.docx 5.3)
       (select round((max(et.total / et.max_total) - min(et.total / et.max_total)) * 100, 1)
          from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id) as spread_pct
  from projects p
  join milestones m on m.academic_year_id = p.academic_year_id;

create view v_project_totals as
select project_id,
       coalesce(sum(points), 0)::numeric(6, 2)        as total_points,
       sum(max_score)::numeric(6, 2)                  as max_points,
       count(*) filter (where points is null)::int    as missing_count
  from v_milestone_scores
 group by project_id;

create view v_student_grades as
select pm.student_id,
       p.id                     as project_id,
       p.academic_year_id,
       tot.total_points,
       tot.missing_count,
       coalesce(a.delta, 0)     as delta,
       a.reason                 as delta_reason,
       project_postponed(p.id)  as postponed,
       g.final_points,
       (select e ->> 'letter' from jsonb_array_elements(y.letter_scale) e
         where (e ->> 'min')::numeric <= g.final_points
         order by (e ->> 'min')::numeric desc limit 1) as letter
  from project_members pm
  join projects p        on p.id = pm.project_id and p.status = 'approved'
  join academic_years y  on y.id = p.academic_year_id
  join v_project_totals tot on tot.project_id = p.id
  left join grade_adjustments a on a.academic_year_id = p.academic_year_id and a.student_id = pm.student_id
  cross join lateral (
    select case when tot.missing_count = 0 and not project_postponed(p.id)
                then greatest(0, least(100, round(tot.total_points + coalesce(a.delta, 0))))::int end as final_points
  ) g;

-- R4: тулгасан/батлагдсан үед үе шатны жин, бүтэц (нэмэх/устгах) түгжээтэй
create or replace function trg_milestones_weight_lock() returns trigger language plpgsql as $$
declare
  v_row    record := coalesce(new, old);
  v_status text;
begin
  select grade_status into v_status from academic_years where id = v_row.academic_year_id;
  if v_status <> 'open' and (tg_op <> 'UPDATE' or new.max_score <> old.max_score) then
    raise exception 'Дүн тулгагдсан эсвэл батлагдсан тул үе шатны жинг өөрчлөх боломжгүй.' using errcode = '42501';
  end if;
  return v_row;
end $$;

alter table milestones drop column quorum;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on v_milestone_scores, v_project_totals, v_student_grades from anon, authenticated;
  end if;
end $$;
