-- Жинхэнэ хамгаалалтын протокол (тэнхимийн загвар «Дипломын жинхэнэ хамгаалалт протокол 2026-01-05»):
--   defense_protocols — толгой мэдээлэл (огноо, эхэлсэн/дууссан цаг, өрөө, дүгнэлт, хөтөлсөн туслах)
--   protocol_notes    — хэлсэн хүн (speaker) + үг, төсөл бүрээр дарааллаар; speaker null = хэлэгчгүй тайлбар.
-- Дүрэм: протокол ЗӨВХӨН final_defense үзлэгт, ЗӨВХӨН тэнхимийн туслах бичнэ.
-- API (@Roles) ба энэ trigger давхар хамгаална. app_role() null = migration/seed (системийн дотоод).

create table defense_protocols (
  milestone_id bigint      primary key references milestones (id) on delete cascade,
  held_on      date,
  started_at   time,
  ended_at     time,
  room         text,
  conclusion   text        not null default '',
  recorder_id  bigint      references users (id),
  updated_at   timestamptz not null default now(),
  constraint defense_protocols_time_chk check (started_at is null or ended_at is null or started_at < ended_at)
);

alter table protocol_notes
  add column speaker    text,
  add column updated_at timestamptz;
create index protocol_notes_milestone_idx on protocol_notes (milestone_id, project_id, id);

create or replace function trg_defense_protocol_guard() returns trigger language plpgsql as $$
begin
  if app_role() is not null and app_role() <> 'dept_assistant' then
    raise exception 'Протоколыг зөвхөн тэнхимийн туслах хөтөлнө' using errcode = '42501';
  end if;
  if not exists (select 1 from milestones where id = new.milestone_id and code = 'final_defense') then
    raise exception 'Протокол зөвхөн жинхэнэ хамгаалалтад хөтлөгдөнө' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger defense_protocols_guard before insert or update on defense_protocols
  for each row execute function trg_defense_protocol_guard();
create trigger protocol_notes_guard before insert or update on protocol_notes
  for each row execute function trg_defense_protocol_guard();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on defense_protocols from anon, authenticated;
  end if;
end $$;
