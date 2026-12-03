-- AI нийцлийн шалгалт: материал ↔ үзлэгийн шалгуур. Зөвхөн зөвлөмж — оноо автоматаар бичихгүй.
create table ai_checks (
  id              bigint generated always as identity primary key,
  submission_id   bigint      not null references submissions (id) on delete cascade,
  kind            text        not null check (kind in ('quick', 'deep')),
  status          text        not null default 'pending' check (status in ('pending', 'done', 'failed')),
  file_hash       text,
  overall_percent numeric(5, 2),
  verdict         text check (verdict in ('ok', 'partial', 'missing')),
  result          jsonb,                 -- {criteria: [{criterion_id, name, percent, verdict, evidence, suggestion}], summary, truncated}
  error           text,
  model           text,
  requested_by    bigint      references users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ai_checks_uk unique (submission_id, kind)
);
create index ai_checks_hash_idx on ai_checks (file_hash) where kind = 'deep' and status = 'done';

-- Гүнзгий шалгалтын хүсэлт бүр (квот тоолох, зардал хянах)
create table ai_requests (
  id            bigint generated always as identity primary key,
  user_id       bigint      not null references users (id),
  submission_id bigint      not null references submissions (id) on delete cascade,
  milestone_id  bigint      not null references milestones (id),
  cached        boolean     not null default false,
  created_at    timestamptz not null default now()
);
create index ai_requests_quota_idx on ai_requests (user_id, milestone_id);

-- Материал бүрийн хамгийн сайн үр дүн: дууссан гүнзгий > хурдан
create view v_ai_best as
select distinct on (submission_id) *
  from ai_checks
 where status = 'done'
 order by submission_id, (kind = 'deep') desc, updated_at desc;

-- Supabase: шинэ хүснэгт PostgREST (anon/authenticated)-оор ил гарахгүй — зөвхөн API сервер хандана.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on ai_checks, ai_requests, v_ai_best from anon, authenticated;
  end if;
end $$;
