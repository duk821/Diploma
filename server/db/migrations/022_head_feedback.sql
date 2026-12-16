-- Тэнхимийн эрхлэгчийн зөвлөмж (2026-12):
-- 1) 5 дахь төрөл: олон улсын сертификат (ганцаарчилсан).
-- 2) Төслийн repository холбоос (GitHub, Hugging Face Spaces г.м): бүтэн дипломыг тэндээс үзнэ.
-- 3) Жинхэнэ хамгаалалт: дотоод багш нар 50%, гадны гишүүд 50% — жигнэсэн дундаж.

insert into thesis_types (code, name, min_members, max_members)
values ('certificate', 'Олон улсын сертификат', 1, 1)
on conflict (code) do nothing;

alter table projects add column if not exists repo_url text;
alter table projects add constraint projects_repo_url_chk check (repo_url is null or (repo_url ~ '^https://' and length(repo_url) <= 500));

-- Баганын нэр, төрөл 005-тай ижил тул replace болно (хамааралтай view-үүд хэвээр).
create or replace view v_milestone_scores as
select p.id   as project_id,
       m.id   as milestone_id,
       m.code,
       m.name,
       m.sort_order,
       m.max_score,
       case when m.code = 'review' then
              (select round(r.score_percent / 100 * m.max_score, 2)
                 from reviews r where r.project_id = p.id and r.status = 'submitted')
            when m.code = 'final_defense' then
              -- Хоёр бүлэг хоёулаа үнэлсэн бол (дотоод дундаж + гадны дундаж) / 2, эс бөгөөс байгаа бүлгийн дундаж
              (select round(coalesce((avg(x.r) filter (where not x.ext) + avg(x.r) filter (where x.ext)) / 2, avg(x.r)) * m.max_score, 2)
                 from (select et.total / et.max_total as r, u.role = 'external' as ext
                         from v_evaluator_totals et join users u on u.id = et.evaluator_id
                        where et.project_id = p.id and et.milestone_id = m.id) x)
            else
              (select round(avg(et.total / et.max_total) * m.max_score, 2)
                 from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id)
       end    as points,
       case when m.code = 'review' then
              (select count(*) from reviews r where r.project_id = p.id and r.status = 'submitted')
            else
              (select count(*) from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id)
       end::int as evaluator_count,
       (select round((max(et.total / et.max_total) - min(et.total / et.max_total)) * 100, 1)
          from v_evaluator_totals et where et.project_id = p.id and et.milestone_id = m.id) as spread_pct
  from projects p
  join milestones m on m.academic_year_id = p.academic_year_id;
