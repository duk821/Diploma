-- Дипломын хамгаалалтын эцсийн тайлан (тэнхимийн загвар «МСМТ Дипломын хамгаалалт тайлан»):
-- системд байхгүй, гараар оруулах мэдээлэл улирал бүрт нэг мөр. Бусад нь (оюутан, сэдэв, комисс, хуваарь,
-- дүн, цагийн тооцоо) системээс автоматаар бөглөгдөнө.
-- Бичих: зөвхөн нарийн бичиг (API + trigger). Унших/татах: нарийн бичиг, эрхлэгч.

create table final_reports (
  academic_year_id      bigint      primary key references academic_years (id) on delete cascade,
  report_date           date,
  decree_date           date,
  decree_no             text        not null default '',
  topic_discussion_date date,
  inspection_rooms      text        not null default '',
  talk_minutes          smallint    not null default 15,
  course_code           text        not null default 'ISFP431',
  prepared_by           bigint      references users (id),
  updated_at            timestamptz not null default now(),
  constraint final_reports_talk_chk check (talk_minutes between 1 and 120)
);

create or replace function trg_final_report_guard() returns trigger language plpgsql as $$
begin
  if app_role() is not null and app_role() <> 'secretary' then
    raise exception 'Эцсийн тайланг зөвхөн нарийн бичиг бэлтгэнэ' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger final_reports_guard before insert or update on final_reports
  for each row execute function trg_final_report_guard();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on final_reports from anon, authenticated;
  end if;
end $$;
