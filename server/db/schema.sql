-- =====================================================================
-- ДТЯУС — Дипломын төслийн явцын удирдлагын систем
-- PostgreSQL 16 schema v1 (Next.js + NestJS + PostgreSQL)
--
-- API (NestJS) нь транзакц бүрийн эхэнд хэрэглэгчийг тодорхойлно:
--   select set_config('app.user_id', '<id>', true), set_config('app.role', '<role>', true);
-- Trigger-ууд эдгээрийг аудит болон хаагдсан үзлэгийн түгжээнд ашиглана.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Төрлүүд
-- ---------------------------------------------------------------------
create type user_role       as enum ('student', 'advisor', 'head', 'reviewer', 'secretary', 'admin');
-- proposed = хэлэлцүүлэгт (зөвхөн багш нарт), open = оюутан сонгоно, taken = батлагдсан төсөлтэй (logic.docx 5.1)
create type topic_status    as enum ('proposed', 'open', 'taken', 'closed');
create type project_status  as enum ('draft', 'submitted', 'revision_requested', 'rejected', 'approved');
create type decision_type   as enum ('approved', 'revision_requested', 'rejected');
create type milestone_code  as enum ('insp1', 'insp2', 'insp3', 'pre_defense', 'final_defense', 'review');
create type record_status   as enum ('draft', 'submitted');
create type committee_role  as enum ('chair', 'member', 'secretary');

-- ---------------------------------------------------------------------
-- 2. Туслах функцууд
-- ---------------------------------------------------------------------
create function app_user_id() returns bigint language sql stable as
  $$ select nullif(current_setting('app.user_id', true), '')::bigint $$;

create function app_role() returns text language sql stable as
  $$ select nullif(current_setting('app.role', true), '') $$;

create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 3. Хэрэглэгч, хичээлийн жил, лавлах
-- ---------------------------------------------------------------------
create table users (
  id            bigint generated always as identity primary key,
  email         text        not null,
  password_hash text        not null,
  full_name     text        not null,     -- trg_users_names: овог + нэрээс бүрдэнэ (4.14)
  last_name     text,
  first_name    text,
  role          user_role   not null,
  student_code  text,
  phone         text,
  position      text,          -- албан тушаал, эрдмийн зэрэг
  organization  text,          -- гадны шүүмжлэгч / комиссын гишүүний байгууллага
  -- Багшийн профайл (logic.docx 4.14 «Багш нар»): зэрэг, өрөө, судалгааны чиглэл, заадаг хичээл, товч намтар
  degree        text,
  room          text,
  research      text,
  courses       text,
  bio           text,
  is_active     boolean     not null default true,
  email_verified_at timestamptz default now(),  -- оюутны өөрийн бүртгэлд null, имэйлээр баталгаажуулна
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint users_full_name_chk    check (length(btrim(full_name)) >= 2),
  constraint users_student_code_chk check (role <> 'student' or student_code is not null)
);
create unique index users_email_uk        on users (lower(email));
create unique index users_student_code_uk on users (upper(student_code)) where student_code is not null;

-- Профайл зураг: жижиг (≤3 MB) тул DB-д хадгална; GET /people/:id/photo-оор зөвхөн нэвтэрсэн хэрэглэгчид өгнө
create table user_photos (
  user_id    bigint      primary key references users (id) on delete cascade,
  mime_type  text        not null,
  data       bytea       not null,
  updated_at timestamptz not null default now(),
  constraint user_photos_mime_chk check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  constraint user_photos_size_chk check (octet_length(data) between 1 and 3145728)
);

-- Имэйл баталгаажуулалт: хэрэглэгч бүрт нэг идэвхтэй токен (sha256 hash хадгална, токен өөрөө биш)
create table email_verifications (
  user_id    bigint      primary key references users (id) on delete cascade,
  token_hash text        not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table academic_years (
  id         bigint generated always as identity primary key,
  name       text     not null,                 -- '2025-2026'
  semester   smallint not null,                 -- 1 = намар, 2 = хавар
  start_date date     not null,
  end_date   date     not null,
  is_active  boolean  not null default false,
  divergence_pct   smallint not null default 30,  -- δ: үнэлэгчдийн зөрүүний анхааруулах босго (%)
  advisor_load_max smallint not null default 8,   -- удирдагчийн ачааллын анхааруулах хязгаар
  -- Дүнгийн тохиргоо (logic.docx 4.13, 5.3): θ тэнцэх босго (урьдчилсан хамгаалалт), Δmax, 12 шатлалт үсэг (МУ-ын стандарт)
  pass_pct         smallint not null default 60,
  delta_max        smallint not null default 0,  -- 0 = тохируулга идэвхгүй
  letter_scale     jsonb    not null default '[{"letter":"A","min":96},{"letter":"A-","min":91},{"letter":"B+","min":88},{"letter":"B","min":84},{"letter":"B-","min":81},{"letter":"C+","min":78},{"letter":"C","min":74},{"letter":"C-","min":71},{"letter":"D+","min":68},{"letter":"D","min":64},{"letter":"D-","min":60},{"letter":"F","min":0}]',
  -- Дүнгийн төлөв (5.4): open → checked (нарийн бичиг тулгасан) → approved (эрхлэгч баталсан)
  grade_status     text     not null default 'open',
  grade_checked_at  timestamptz,
  grade_approved_at timestamptz,
  -- Өөрийн үнэлгээний босго (4.5): кредит, ҮГД, нэгдсэн шалгалт (BCE221); холбоос хичээл мөр бүрт «КОД Нэр»
  sa_min_credits   smallint     not null default 116,
  sa_min_gpa       numeric(3,2) not null default 2.00,
  sa_min_exam      smallint     not null default 75,
  sa_courses       text         not null default 'ISP324 Мэдээллийн системийн төсөл',
  created_at timestamptz not null default now(),
  constraint academic_years_settings_chk check (divergence_pct between 0 and 100 and advisor_load_max >= 1
    and pass_pct between 0 and 100 and delta_max between 0 and 20 and jsonb_typeof(letter_scale) = 'array'),
  constraint academic_years_grade_status_chk check (grade_status in ('open', 'checked', 'approved')),
  constraint academic_years_uk        unique (name, semester),
  constraint academic_years_sem_chk   check (semester in (1, 2)),
  constraint academic_years_dates_chk check (start_date < end_date)
);
create unique index academic_years_one_active on academic_years (is_active) where is_active;

create table thesis_types (
  code        text     primary key,
  name        text     not null unique,
  min_members smallint not null default 1,
  max_members smallint not null,
  constraint thesis_types_members_chk check (min_members >= 1 and max_members >= min_members and max_members <= 3)
);

insert into thesis_types (code, name, min_members, max_members) values
  ('development',     'Бүтээгдэхүүн хөгжүүлэлт',         1, 3),
  ('analysis_design', 'Системийн шинжилгээ ба зохиомж',  1, 1),
  ('research',        'Судалгааны ажил',                 1, 1),
  ('innovation',      'Инновацийн судалгаа',             1, 2);

-- ---------------------------------------------------------------------
-- 4. Сэдэв, төсөл, гишүүд, шийдвэр
-- ---------------------------------------------------------------------
-- Байгууллагын нийтийн холбоос (4.7): байгууллага тус бүрт токен; хаавал холбоос ажиллахгүй
create table org_links (
  id         bigint generated always as identity primary key,
  name       text        not null,
  token      text        not null unique,
  is_active  boolean     not null default true,
  created_by bigint      not null references users (id),
  created_at timestamptz not null default now(),
  constraint org_links_name_chk check (length(btrim(name)) between 2 and 200)
);

create table topics (
  id               bigint generated always as identity primary key,
  academic_year_id bigint       not null references academic_years (id),
  thesis_type      text         not null references thesis_types (code),
  title            text         not null,
  title_en         text,
  problem          text         not null default '',
  objective        text         not null default '',
  expected_result  text         not null default '',
  organization     text,
  proposed_by      bigint       not null references users (id),  -- байгууллагын санал: холбоос үүсгэсэн багш
  org_link_id      bigint       references org_links (id),
  org_contact      jsonb,                                         -- зөвхөн багш нарт (5.6)
  status           topic_status not null default 'proposed',
  created_at       timestamptz  not null default now(),
  updated_at       timestamptz  not null default now(),
  constraint topics_id_year_uk unique (id, academic_year_id),
  constraint topics_title_len check (length(btrim(title)) >= 5)
);
create index topics_year_status_idx on topics (academic_year_id, status);

-- Сэдвийн хэлэлцүүлэг: зөвхөн багш нар (оюутанд харагдахгүй)
create table topic_comments (
  id         bigint generated always as identity primary key,
  topic_id   bigint      not null references topics (id) on delete cascade,
  author_id  bigint      not null references users (id),
  body       text        not null,
  created_at timestamptz not null default now(),
  constraint topic_comments_body_chk check (length(btrim(body)) between 1 and 4000)
);
create index topic_comments_topic_idx on topic_comments (topic_id);

create table projects (
  id               bigint generated always as identity primary key,
  topic_id         bigint         not null,
  academic_year_id bigint         not null,
  advisor_id       bigint         references users (id),
  status           project_status not null default 'draft',
  decision_comment text,
  submitted_at     timestamptz,
  decided_at       timestamptz,
  decided_by       bigint         references users (id),
  created_at       timestamptz    not null default now(),
  updated_at       timestamptz    not null default now(),
  constraint projects_id_year_uk unique (id, academic_year_id),
  constraint projects_topic_fk   foreign key (topic_id, academic_year_id) references topics (id, academic_year_id),
  constraint projects_advisor_chk check (advisor_id is null or status = 'approved')
);
-- Нэг сэдэвт нэг л идэвхтэй хүсэлт: түрүүлж илгээсэн баг авна (татгалзвал чөлөөлөгдөнө).
create unique index projects_topic_active_uk on projects (topic_id) where status in ('submitted', 'revision_requested', 'approved');
create index projects_advisor_idx on projects (advisor_id);
create index projects_status_idx  on projects (academic_year_id, status);

create table project_members (
  project_id       bigint  not null,
  academic_year_id bigint  not null,
  student_id       bigint  not null references users (id),
  is_leader        boolean not null default false,
  joined_at        timestamptz not null default now(),
  primary key (project_id, student_id),
  constraint project_members_project_fk foreign key (project_id, academic_year_id)
    references projects (id, academic_year_id) on delete cascade,
  constraint project_members_one_per_year unique (student_id, academic_year_id)
);
create unique index project_members_one_leader on project_members (project_id) where is_leader;

create table topic_decisions (
  id         bigint generated always as identity primary key,
  project_id bigint        not null references projects (id) on delete cascade,
  decision   decision_type not null,
  comment    text,
  decided_by bigint        not null references users (id),
  created_at timestamptz   not null default now(),
  constraint topic_decisions_comment_chk check (decision = 'approved' or length(btrim(coalesce(comment, ''))) > 0)
);
create index topic_decisions_project_idx on topic_decisions (project_id);

-- ---------------------------------------------------------------------
-- 5. Milestone, шалгуур, рубрик, комисс, хуваарь
-- ---------------------------------------------------------------------
create table milestones (
  id               bigint generated always as identity primary key,
  academic_year_id bigint         not null references academic_years (id),
  code             milestone_code not null,
  name             text           not null,
  sort_order       smallint       not null,
  max_score        numeric(5, 2)  not null,
  start_date       date,
  due_date         date,
  room             text,
  is_open          boolean        not null default true,
  quorum           smallint       not null default 2,  -- зөвхөн мэдээлэл: «N багш» (logic.docx 5.3)
  created_at       timestamptz    not null default now(),
  updated_at       timestamptz    not null default now(),
  constraint milestones_quorum_chk check (quorum between 1 and 20),
  constraint milestones_uk        unique (academic_year_id, code),
  constraint milestones_max_chk   check (max_score > 0 and max_score <= 100),
  constraint milestones_dates_chk check (start_date is null or due_date is null or start_date <= due_date)
);

create table criteria (
  id           bigint generated always as identity primary key,
  milestone_id bigint        not null references milestones (id) on delete cascade,
  thesis_type  text          not null references thesis_types (code),
  name         text          not null,
  max_score    numeric(5, 2) not null default 10,
  sort_order   smallint      not null,
  constraint criteria_uk      unique (milestone_id, thesis_type, sort_order),
  constraint criteria_max_chk check (max_score > 0)
);

create table rubric_levels (
  id           bigint generated always as identity primary key,
  criterion_id bigint        not null references criteria (id) on delete cascade,
  label        text          not null,          -- 'Маш сайн', 'Сайн', 'Дунд', 'Хангалтгүй'
  min_score    numeric(5, 2) not null,
  max_score    numeric(5, 2) not null,
  description  text          not null default '',
  constraint rubric_levels_uk        unique (criterion_id, label),
  constraint rubric_levels_range_chk check (min_score >= 0 and min_score <= max_score)
);

create table committee_members (
  milestone_id bigint         not null references milestones (id) on delete cascade,
  user_id      bigint         not null references users (id),
  role         committee_role not null default 'member',
  primary key (milestone_id, user_id)
);

create table schedule_slots (
  id           bigint generated always as identity primary key,
  milestone_id bigint      not null references milestones (id) on delete cascade,
  project_id   bigint      not null references projects (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  room         text,
  constraint schedule_slots_uk       unique (milestone_id, project_id),
  constraint schedule_slots_time_chk check (starts_at < ends_at)
);

-- ---------------------------------------------------------------------
-- 6. Материал, үнэлгээ, шүүмж, протокол, аудит
-- ---------------------------------------------------------------------
create table submissions (
  id           bigint generated always as identity primary key,
  project_id   bigint      not null references projects (id) on delete cascade,
  milestone_id bigint      not null references milestones (id),
  uploaded_by  bigint      not null references users (id),
  file_name    text        not null,
  storage_key  text        not null unique,
  mime_type    text        not null,
  size_bytes   integer     not null,
  version      smallint    not null default 1,
  note         text,
  created_at   timestamptz not null default now(),
  constraint submissions_version_uk unique (project_id, milestone_id, version),
  constraint submissions_size_chk   check (size_bytes > 0 and size_bytes <= 20971520),
  constraint submissions_mime_chk   check (mime_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'))
);

create table evaluations (
  id           bigint generated always as identity primary key,
  project_id   bigint        not null references projects (id) on delete cascade,
  milestone_id bigint        not null references milestones (id) on delete cascade,
  evaluator_id bigint        not null references users (id),
  status       record_status not null default 'draft',
  feedback     text          not null default '',
  submitted_at timestamptz,
  created_at   timestamptz   not null default now(),
  updated_at   timestamptz   not null default now(),
  constraint evaluations_uk unique (project_id, milestone_id, evaluator_id)
);
create index evaluations_milestone_idx on evaluations (milestone_id);

create table evaluation_scores (
  evaluation_id bigint        not null references evaluations (id) on delete cascade,
  criterion_id  bigint        not null references criteria (id),
  score         numeric(5, 2) not null,
  comment       text          not null default '',
  primary key (evaluation_id, criterion_id),
  constraint evaluation_scores_nonneg check (score >= 0)
);

create table reviews (
  id            bigint generated always as identity primary key,
  project_id    bigint        not null unique references projects (id) on delete cascade,
  reviewer_id   bigint        not null references users (id),
  assigned_by   bigint        references users (id),
  due_date      date,
  significance  text          not null default '',
  analysis      text          not null default '',
  weaknesses    text          not null default '',
  conclusion    text          not null default '',
  score_percent numeric(5, 2),
  status        record_status not null default 'draft',
  submitted_at  timestamptz,
  created_at    timestamptz   not null default now(),
  updated_at    timestamptz   not null default now(),
  constraint reviews_percent_chk check (score_percent is null or score_percent between 0 and 100),
  constraint reviews_submit_chk  check (status = 'draft' or (score_percent is not null and length(btrim(conclusion)) > 0))
);
create index reviews_reviewer_idx on reviews (reviewer_id);

create table protocol_notes (
  id           bigint generated always as identity primary key,
  project_id   bigint      not null references projects (id) on delete cascade,
  milestone_id bigint      not null references milestones (id) on delete cascade,
  author_id    bigint      not null references users (id),
  note         text        not null,
  created_at   timestamptz not null default now()
);

create table audit_log (
  id         bigint generated always as identity primary key,
  actor_id   bigint      references users (id),
  table_name text        not null,
  row_key    text        not null,
  action     text        not null,
  old_data   jsonb,
  new_data   jsonb,
  created_at timestamptz not null default now(),
  constraint audit_log_action_chk check (action in ('INSERT', 'UPDATE', 'DELETE'))
);
create index audit_log_row_idx on audit_log (table_name, row_key);

-- ---------------------------------------------------------------------
-- 7. Trigger: бизнес дүрэм
-- ---------------------------------------------------------------------
create function trg_projects_guard() returns trigger language plpgsql as $$
begin
  if new.advisor_id is not null and (tg_op = 'INSERT' or new.advisor_id is distinct from old.advisor_id) then
    if not exists (select 1 from users where id = new.advisor_id and role in ('advisor', 'head', 'secretary') and is_active) then
      raise exception 'Удирдагчаар зөвхөн идэвхтэй багшийг оноох боломжтой' using errcode = '23514';
    end if;
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
    new.submitted_at := now();
  end if;
  return new;
end $$;
create trigger projects_guard before insert or update on projects
  for each row execute function trg_projects_guard();

create function trg_project_members_guard() returns trigger language plpgsql as $$
declare
  v_max smallint;
  v_cnt int;
begin
  if not exists (select 1 from users where id = new.student_id and role = 'student') then
    raise exception 'Зөвхөн оюутан төслийн гишүүн байна' using errcode = '23514';
  end if;
  select tt.max_members into v_max
    from projects p join topics t on t.id = p.topic_id join thesis_types tt on tt.code = t.thesis_type
   where p.id = new.project_id;
  select count(*) into v_cnt from project_members where project_id = new.project_id and student_id <> new.student_id;
  if v_cnt + 1 > v_max then
    raise exception 'Энэ төрлийн төсөлд хамгийн ихдээ % гишүүн байна', v_max using errcode = '23514';
  end if;
  return new;
end $$;
create trigger project_members_guard before insert or update on project_members
  for each row execute function trg_project_members_guard();

create function trg_submissions_guard() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from project_members where project_id = new.project_id and student_id = new.uploaded_by) then
    raise exception 'Зөвхөн төслийн гишүүн материал оруулна' using errcode = '42501';
  end if;
  if not exists (
    select 1 from milestones m join projects p on p.academic_year_id = m.academic_year_id
     where m.id = new.milestone_id and p.id = new.project_id and m.is_open) then
    raise exception 'Энэ үзлэгт материал оруулах хугацаа хаагдсан' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger submissions_guard before insert on submissions
  for each row execute function trg_submissions_guard();

create function trg_evaluations_guard() returns trigger language plpgsql as $$
declare
  v_missing int;
begin
  if (select code from milestones where id = new.milestone_id) = 'review' then
    raise exception 'Шүүмжийг reviews хүснэгтэд бүртгэнэ' using errcode = '23514';
  end if;
  -- P8: урьдчилсан хамгаалалтад тэнцээгүй (хойшилсон) төслийг жинхэнэ хамгаалалтад үнэлэхгүй
  if (select code from milestones where id = new.milestone_id) = 'final_defense' and project_postponed(new.project_id) then
    raise exception 'Төгсөлт хойшилсон тул жинхэнэ хамгаалалтад үнэлэх боломжгүй' using errcode = '23514';
  end if;
  if not exists (select 1 from projects where id = new.project_id and status = 'approved') then
    raise exception 'Батлагдаагүй төсөлд үнэлгээ өгөхгүй' using errcode = '23514';
  end if;
  if not exists (select 1 from committee_members where milestone_id = new.milestone_id and user_id = new.evaluator_id)
     and not exists (select 1 from projects where id = new.project_id and advisor_id = new.evaluator_id)
     and not exists (select 1 from users where id = new.evaluator_id and role = 'head' and is_active) then
    raise exception 'Үнэлэгч энэ үзлэгийн комисст ороогүй байна' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.status = 'draft' and coalesce(app_role(), '') <> 'secretary' then
    raise exception 'Илгээсэн үнэлгээг ноорог болгох эрхгүй' using errcode = '42501';
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    select count(*) into v_missing
      from criteria c
      join topics t on t.thesis_type = c.thesis_type
      join projects p on p.topic_id = t.id
     where p.id = new.project_id and c.milestone_id = new.milestone_id
       and not exists (select 1 from evaluation_scores s where s.evaluation_id = new.id and s.criterion_id = c.id);
    if v_missing > 0 then
      raise exception 'Илгээхийн өмнө бүх шалгуурт оноо өгнө үү (% дутуу)', v_missing using errcode = '23514';
    end if;
    new.submitted_at := now();
  end if;
  return new;
end $$;
create trigger evaluations_guard before insert or update on evaluations
  for each row execute function trg_evaluations_guard();

create function trg_evaluation_scores_guard() returns trigger language plpgsql as $$
declare
  v_max       numeric;
  v_crit_ms   bigint;
  v_crit_type text;
  v_eval_ms   bigint;
  v_proj_type text;
  v_open      boolean;
begin
  select c.max_score, c.milestone_id, c.thesis_type into v_max, v_crit_ms, v_crit_type
    from criteria c where c.id = new.criterion_id;
  select e.milestone_id, t.thesis_type, m.is_open into v_eval_ms, v_proj_type, v_open
    from evaluations e
    join projects p on p.id = e.project_id
    join topics t on t.id = p.topic_id
    join milestones m on m.id = e.milestone_id
   where e.id = new.evaluation_id;
  if v_crit_ms <> v_eval_ms or v_crit_type <> v_proj_type then
    raise exception 'Шалгуур энэ үнэлгээнд хамаарахгүй' using errcode = '23514';
  end if;
  if new.score > v_max then
    raise exception 'Оноо шалгуурын дээд оноо (%)-оос хэтэрсэн', v_max using errcode = '23514';
  end if;
  if not v_open and coalesce(app_role(), '') <> 'secretary' then
    raise exception 'Үзлэг хаагдсан тул оноо өөрчлөх боломжгүй' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger evaluation_scores_guard before insert or update on evaluation_scores
  for each row execute function trg_evaluation_scores_guard();

create function trg_reviews_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.status = 'submitted' and coalesce(app_role(), '') <> 'secretary' then
    raise exception 'Илгээсэн шүүмжийг засах боломжгүй' using errcode = '42501';
  end if;
  if not exists (select 1 from users where id = new.reviewer_id and role in ('reviewer', 'advisor', 'head', 'secretary') and is_active) then
    raise exception 'Шүүмжлэгчээр зөвхөн багш эсвэл шүүмжлэгч эрхтэй хэрэглэгчийг оноох боломжтой' using errcode = '23514';
  end if;
  if exists (select 1 from projects where id = new.project_id and advisor_id = new.reviewer_id) then
    raise exception 'Удирдагч өөрийн оюутны шүүмжлэгч байж болохгүй' using errcode = '23514';
  end if;
  if not exists (select 1 from projects where id = new.project_id and status = 'approved') then
    raise exception 'Батлагдаагүй төсөлд шүүмжлэгч оноохгүй' using errcode = '23514';
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    new.submitted_at := now();
  end if;
  return new;
end $$;
create trigger reviews_guard before insert or update on reviews
  for each row execute function trg_reviews_guard();

-- Сэдвийн шийдвэр: түүх хадгалж, төсөл ба сэдвийн төлөвийг нэг транзакцаар шинэчилнэ
create function decide_project(p_project bigint, p_decision decision_type, p_comment text, p_actor bigint, p_advisor bigint default null)
returns projects language plpgsql as $$
declare
  v_row     projects;
  v_advisor bigint;
begin
  select * into v_row from projects where id = p_project for update;
  if not found then
    raise exception 'Төсөл олдсонгүй' using errcode = 'P0002';
  end if;
  if v_row.status <> 'submitted' then
    raise exception 'Зөвхөн хянуулахаар илгээсэн төсөлд шийдвэр гаргана' using errcode = '23514';
  end if;
  if p_decision = 'approved' then
    -- Удирдагч: тэнхимийн сонгосон багш, эс бөгөөс сэдвийг санал болгосон багш (оюутны сэдэвт заавал сонгоно).
    v_advisor := coalesce(p_advisor,
      (select t.proposed_by from topics t join users u on u.id = t.proposed_by
        where t.id = v_row.topic_id and u.role in ('advisor', 'head', 'secretary')));
    if v_advisor is null then
      raise exception 'Батлахад удирдагч оноох шаардлагатай' using errcode = '23514';
    end if;
  end if;
  insert into topic_decisions (project_id, decision, comment, decided_by)
  values (p_project, p_decision, nullif(btrim(p_comment), ''), p_actor);
  update projects
     set status = p_decision::text::project_status,
         advisor_id = case when p_decision = 'approved' then v_advisor else advisor_id end,
         decision_comment = nullif(btrim(p_comment), ''),
         decided_at = now(),
         decided_by = p_actor
   where id = p_project
  returning * into v_row;
  if p_decision = 'approved' then
    update topics set status = 'taken' where id = v_row.topic_id;
  end if;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- 8. updated_at ба аудит
-- ---------------------------------------------------------------------
create trigger users_updated_at       before update on users       for each row execute function set_updated_at();
create trigger topics_updated_at      before update on topics      for each row execute function set_updated_at();
create trigger projects_updated_at    before update on projects    for each row execute function set_updated_at();
create trigger milestones_updated_at  before update on milestones  for each row execute function set_updated_at();
create trigger evaluations_updated_at before update on evaluations for each row execute function set_updated_at();
create trigger reviews_updated_at     before update on reviews     for each row execute function set_updated_at();

create function trg_audit() returns trigger language plpgsql as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into audit_log (actor_id, table_name, row_key, action, old_data, new_data)
  values (
    app_user_id(),
    tg_table_name,
    coalesce(v_row ->> 'id', nullif(concat_ws(':', v_row ->> 'evaluation_id', v_row ->> 'criterion_id'), ''), v_row ->> 'project_id', ''),
    tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) - 'password_hash' end,
    case when tg_op <> 'DELETE' then to_jsonb(new) - 'password_hash' end
  );
  return null;
end $$;

create trigger users_audit             after update of role, is_active on users  for each row execute function trg_audit();
create trigger projects_audit          after insert or update or delete on projects          for each row execute function trg_audit();
create trigger evaluations_audit       after insert or update or delete on evaluations       for each row execute function trg_audit();
create trigger evaluation_scores_audit after insert or update or delete on evaluation_scores for each row execute function trg_audit();
create trigger reviews_audit           after insert or update or delete on reviews           for each row execute function trg_audit();

-- ---------------------------------------------------------------------
-- 9. Онооны view
-- ---------------------------------------------------------------------
-- Үнэлэгч бүрийн илгээсэн нийлбэр ба тухайн төрлийн шалгууруудын дээд нийлбэр
create view v_evaluator_totals as
select e.id           as evaluation_id,
       e.project_id,
       e.milestone_id,
       e.evaluator_id,
       sum(s.score)   as total,
       (select sum(c.max_score)
          from criteria c
          join topics t on t.thesis_type = c.thesis_type
          join projects p on p.topic_id = t.id
         where p.id = e.project_id and c.milestone_id = e.milestone_id) as max_total
  from evaluations e
  join evaluation_scores s on s.evaluation_id = e.id
 where e.status = 'submitted'
 group by e.id;

-- Төсөл × milestone: үнэлэгчдийн хувийн дундажийг milestone-ийн дээд оноонд шилжүүлнэ.
-- Шүүмжийн milestone: шүүмжлэгчийн хувь × дээд оноо.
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
       case when m.code = 'review' then 1 else m.quorum end as quorum,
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

-- Хичээлийн жилийн онооны бүтэц 100 байгаа эсэхийг шалгах
create view v_year_score_structure as
select academic_year_id, sum(max_score)::numeric(6, 2) as total_max, count(*)::int as milestone_count
  from milestones
 group by academic_year_id;

-- ================================================================== Дүнгийн нэгтгэл (logic.docx 4.12, 5.3, 5.4; R3, R4)

-- Эрхлэгчийн тохируулга Δ: оюутан тус бүрт, |Δ| ≤ Δmax, шалтгаан заавал
create table grade_adjustments (
  id               bigint generated always as identity primary key,
  academic_year_id bigint       not null references academic_years (id),
  student_id       bigint       not null references users (id),
  delta            numeric(4, 1) not null,
  reason           text         not null,
  set_by           bigint       references users (id),
  updated_at       timestamptz  not null default now(),
  constraint grade_adjustments_uk unique (academic_year_id, student_id),
  constraint grade_adjustments_reason_chk check (length(btrim(reason)) between 3 and 1000),
  constraint grade_adjustments_delta_chk check (delta <> 0)
);

-- Дүнгийн алхмын түүх (тулгасан, баталсан, дахин нээсэн + шалтгаан)
create table grade_events (
  id               bigint generated always as identity primary key,
  academic_year_id bigint      not null references academic_years (id),
  action           text        not null,
  reason           text,
  actor_id         bigint      references users (id),
  created_at       timestamptz not null default now(),
  constraint grade_events_action_chk check (action in ('checked', 'approved', 'reopened')),
  constraint grade_events_reason_chk check (action <> 'reopened' or length(btrim(coalesce(reason, ''))) >= 3)
);
create index grade_events_year_idx on grade_events (academic_year_id, created_at);

-- Нэг цэгийн түгжээ (5.4): батлагдсан бол хориглоно; тулгасан үед онооны өөрчлөлт тулгалтыг цуцална (R3).
create function assert_grades_open(p_year bigint, p_affects boolean) returns void language plpgsql as $$
declare
  v_status text;
begin
  select grade_status into v_status from academic_years where id = p_year;
  if v_status = 'approved' then
    raise exception 'Дүн батлагдсан тул өөрчлөх боломжгүй. Эрхлэгч дахин нээсний дараа засна.' using errcode = '42501';
  end if;
  if v_status = 'checked' and p_affects then
    update academic_years set grade_status = 'open', grade_checked_at = null where id = p_year;
  end if;
end $$;

create function trg_grades_lock() returns trigger language plpgsql as $$
declare
  v_row     record := coalesce(new, old);
  v_year    bigint;
  v_affects boolean := true;
begin
  case tg_table_name
    when 'evaluations', 'reviews' then
      select academic_year_id into v_year from projects where id = v_row.project_id;
      -- Ноорог үнэлгээ/шүүмж нийт дүнд ордоггүй тул тулгалтыг цуцлахгүй
      v_affects := (tg_op <> 'INSERT' and old.status = 'submitted') or (tg_op <> 'DELETE' and new.status = 'submitted');
    when 'evaluation_scores' then
      select p.academic_year_id, e.status = 'submitted' into v_year, v_affects
        from evaluations e join projects p on p.id = e.project_id where e.id = v_row.evaluation_id;
    when 'criteria' then
      select academic_year_id into v_year from milestones where id = v_row.milestone_id;
    when 'grade_adjustments' then
      v_year := v_row.academic_year_id;
  end case;
  if v_year is not null then
    perform assert_grades_open(v_year, coalesce(v_affects, false));
  end if;
  return v_row;
end $$;
create trigger evaluations_grades_lock       before insert or update or delete on evaluations       for each row execute function trg_grades_lock();
create trigger evaluation_scores_grades_lock before insert or update or delete on evaluation_scores for each row execute function trg_grades_lock();
create trigger reviews_grades_lock           before insert or update or delete on reviews           for each row execute function trg_grades_lock();
create trigger criteria_grades_lock          before insert or update or delete on criteria          for each row execute function trg_grades_lock();
create trigger grade_adjustments_grades_lock before insert or update or delete on grade_adjustments for each row execute function trg_grades_lock();

-- R4: тулгасан/батлагдсан үед үе шатны жин, квор, бүтэц (нэмэх/устгах) түгжээтэй
create function trg_milestones_weight_lock() returns trigger language plpgsql as $$
declare
  v_row    record := coalesce(new, old);
  v_status text;
begin
  select grade_status into v_status from academic_years where id = v_row.academic_year_id;
  if v_status <> 'open' and (tg_op <> 'UPDATE' or new.max_score <> old.max_score or new.quorum <> old.quorum) then
    raise exception 'Дүн тулгагдсан эсвэл батлагдсан тул үе шатны жин, кворыг өөрчлөх боломжгүй.' using errcode = '42501';
  end if;
  return v_row;
end $$;
create trigger milestones_weight_lock before insert or update or delete on milestones
  for each row execute function trg_milestones_weight_lock();

-- θ ба үсгэн шатлал дүнг өөрчилдөг тул мөн түгжинэ
create function trg_years_grade_settings_lock() returns trigger language plpgsql as $$
begin
  if old.grade_status <> 'open' and (new.pass_pct <> old.pass_pct or new.letter_scale <> old.letter_scale) then
    raise exception 'Дүн тулгагдсан эсвэл батлагдсан тул θ, үсгэн шатлалыг өөрчлөх боломжгүй.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger academic_years_grade_settings_lock before update on academic_years
  for each row execute function trg_years_grade_settings_lock();

-- Δ-ийн хязгаар: Δmax = 0 бол идэвхгүй
create function trg_grade_adjustments_guard() returns trigger language plpgsql as $$
declare
  v_max smallint;
begin
  select delta_max into v_max from academic_years where id = new.academic_year_id;
  if v_max = 0 then
    raise exception 'Δ тохируулга идэвхгүй (Δmax = 0). Тохиргооноос идэвхжүүлнэ.' using errcode = '23514';
  end if;
  if abs(new.delta) > v_max then
    raise exception 'Δ нь ±% -аас хэтрэхгүй.', v_max using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger grade_adjustments_guard before insert or update on grade_adjustments
  for each row execute function trg_grade_adjustments_guard();
create trigger grade_adjustments_audit after insert or update or delete on grade_adjustments
  for each row execute function trg_audit();

-- Оюутны эцсийн дүн (5.3): G = round(T + Δ) зөвхөн бүх үе шат үнэлэгдсэн, хойшлоогүй үед; 0–100 хооронд.
-- Хойшилсон = урьдчилсан хамгаалалтын оноо < θ%.
-- ---------------------------------------------------------------------
-- P8: илгээлтийн сэтгэгдэл, хамгаалалтын бэлтгэл, ажлын төлөвлөгөө, хуваарийн давхцал
-- ---------------------------------------------------------------------
create table submission_comments (
  id            bigint generated always as identity primary key,
  submission_id bigint      not null references submissions (id) on delete cascade,
  author_id     bigint      not null references users (id),
  body          text        not null,
  created_at    timestamptz not null default now(),
  constraint submission_comments_body_chk check (length(btrim(body)) between 1 and 2000)
);
create index submission_comments_sub_idx on submission_comments (submission_id);

-- Төсөл бүрийн хамгаалалтын бэлтгэл (logic.docx 4.8): урьдчилсан хамгаалалтын шийдвэр, хавтас, Turnitin, удирдагчийн тодорхойлолт
create table project_defense (
  project_id         bigint primary key references projects (id) on delete cascade,
  pre_defense_result text,
  pre_defense_reason text,
  pre_defense_by     bigint references users (id),
  pre_defense_at     timestamptz,
  hardcopy_at        timestamptz,
  hardcopy_by        bigint references users (id),
  plagiarism_pct     numeric(5, 2),
  plagiarism_by      bigint references users (id),
  plagiarism_at      timestamptz,
  reference          text,
  reference_at       timestamptz,
  constraint project_defense_result_chk check (pre_defense_result is null or pre_defense_result in ('passed', 'failed')),
  constraint project_defense_pct_chk    check (plagiarism_pct is null or plagiarism_pct between 0 and 100),
  constraint project_defense_ref_chk    check (reference is null or length(btrim(reference)) between 10 and 8000)
);

-- Ажлын төлөвлөгөө: оюутан бөглөж илгээнэ → удирдагч батална / буцаана
create table project_plans (
  project_id bigint      primary key references projects (id) on delete cascade,
  content    text        not null default '',
  status     text        not null default 'draft',
  comment    text,
  decided_by bigint      references users (id),
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint project_plans_status_chk  check (status in ('draft', 'submitted', 'approved', 'returned')),
  constraint project_plans_content_chk check (length(content) <= 8000),
  constraint project_plans_submit_chk  check (status = 'draft' or length(btrim(content)) >= 20)
);

/** Хойшилсон: тэнхимийн шийдвэр «тэнцээгүй», шийдвэргүй бол урьдчилсан хамгаалалтын оноо < θ. */
create function project_postponed(p_project bigint) returns boolean language sql stable as $$
  select coalesce(d.pre_defense_result = 'failed', pre.points < pre.max_score * y.pass_pct / 100.0, false)
    from projects p
    join academic_years y on y.id = p.academic_year_id
    left join project_defense d on d.project_id = p.id
    left join v_milestone_scores pre on pre.project_id = p.id and pre.code = 'pre_defense'
   where p.id = p_project
$$;

/** Нэг өрөөнд цаг давхцахыг хориглоно (4.10); хойшилсон төслийг жинхэнэ хамгаалалтад товлохгүй. */
create function trg_schedule_slots_guard() returns trigger language plpgsql as $$
begin
  if new.room is not null and btrim(new.room) <> '' and exists (
       select 1 from schedule_slots s
        where not (s.milestone_id = new.milestone_id and s.project_id = new.project_id)
          and lower(btrim(s.room)) = lower(btrim(new.room))
          and s.starts_at < new.ends_at and new.starts_at < s.ends_at) then
    raise exception 'Энэ өрөөнд тухайн цагт өөр хуваарь байна' using errcode = '23505';
  end if;
  if (select code from milestones where id = new.milestone_id) = 'final_defense' and project_postponed(new.project_id) then
    raise exception 'Төгсөлт хойшилсон тул жинхэнэ хамгаалалтад товлох боломжгүй' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger schedule_slots_guard before insert or update on schedule_slots
  for each row execute function trg_schedule_slots_guard();

-- Урьдчилсан хамгаалалтын шийдвэр эцсийн дүнд нөлөөлнө: дүнгийн түгжээг (5.4, R3) мөрдөнө
create function trg_project_defense_lock() returns trigger language plpgsql as $$
begin
  if new.pre_defense_result is distinct from (case when tg_op = 'UPDATE' then old.pre_defense_result end) then
    perform assert_grades_open((select academic_year_id from projects where id = new.project_id), true);
  end if;
  return new;
end $$;
create trigger project_defense_grades_lock before insert or update on project_defense
  for each row execute function trg_project_defense_lock();
create trigger project_defense_audit after insert or update or delete on project_defense for each row execute function trg_audit();
create trigger project_plans_audit   after insert or update or delete on project_plans   for each row execute function trg_audit();
create trigger project_plans_updated_at before update on project_plans for each row execute function set_updated_at();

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

-- ---------------------------------------------------------------------
-- P9: мэдэгдэл, имэйлийн дараалал, сануулга, хуанли, үндсэн суваг (logic.docx 4.2–4.4, 5.5)
-- ---------------------------------------------------------------------
create table notifications (
  id         bigint generated always as identity primary key,
  user_id    bigint      not null references users (id) on delete cascade,
  kind       text        not null,
  title      text        not null,
  body       text        not null default '',
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);

-- Минут тутмын илгээгч: 5 удаа бүтэлгүйтвэл failed, 48 цагаас хуучныг skipped, @example.com руу хэзээ ч илгээхгүй
create table email_outbox (
  id         bigint generated always as identity primary key,
  to_email   text        not null,
  subject    text        not null,
  body       text        not null,
  link       text,
  status     text        not null default 'pending',
  attempts   smallint    not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  constraint email_outbox_status_chk check (status in ('pending', 'sent', 'failed', 'skipped'))
);
create index email_outbox_pending_idx on email_outbox (created_at) where status = 'pending';

-- Сануулга бүр нэг л удаа (түлхүүр: төрөл:обьект:хүлээн авагч:хоног)
create table reminder_log (
  key        text        primary key,
  created_at timestamptz not null default now()
);

create table calendar_events (
  id          bigint generated always as identity primary key,
  kind        text        not null,          -- department | meeting | personal
  title       text        not null,
  description text        not null default '',
  starts_on   date        not null,
  start_time  time,
  end_time    time,
  owner_id    bigint      not null references users (id) on delete cascade,
  project_id  bigint      references projects (id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint calendar_events_kind_chk    check (kind in ('department', 'meeting', 'personal')),
  constraint calendar_events_title_chk   check (length(btrim(title)) between 2 and 200),
  constraint calendar_events_meeting_chk check ((kind = 'meeting') = (project_id is not null)),
  constraint calendar_events_time_chk    check (end_time is null or (start_time is not null and start_time < end_time))
);
create index calendar_events_day_idx on calendar_events (starts_on);

create table posts (
  id          bigint generated always as identity primary key,
  author_id   bigint      not null references users (id),
  kind        text        not null default 'notice',   -- notice | task
  title       text        not null,
  body        text        not null default '',
  pinned      boolean     not null default false,
  milestone_id bigint     references milestones (id) on delete set null,
  due_date    date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint posts_kind_chk  check (kind in ('notice', 'task')),
  constraint posts_title_chk check (length(btrim(title)) between 2 and 200),
  constraint posts_body_chk  check (length(body) <= 8000),
  constraint posts_task_chk  check (kind = 'notice' or due_date is not null)
);
create trigger posts_updated_at before update on posts for each row execute function set_updated_at();

create table post_attachments (
  id          bigint generated always as identity primary key,
  post_id     bigint      not null references posts (id) on delete cascade,
  file_name   text        not null,
  storage_key text        not null unique,
  mime_type   text        not null,
  size_bytes  integer     not null,
  constraint post_attachments_size_chk check (size_bytes > 0 and size_bytes <= 20971520)
);

create table post_comments (
  id         bigint generated always as identity primary key,
  post_id    bigint      not null references posts (id) on delete cascade,
  author_id  bigint      not null references users (id),
  body       text        not null,
  created_at timestamptz not null default now(),
  constraint post_comments_body_chk check (length(btrim(body)) between 1 and 2000)
);

create table post_reactions (
  post_id bigint not null references posts (id) on delete cascade,
  user_id bigint not null references users (id) on delete cascade,
  primary key (post_id, user_id)
);

-- ---------------------------------------------------------------------
-- P10: нэр, нууц үг сэргээх, төгсөгчийн бүртгэл, өөрийн үнэлгээ, байгууллагын санал (logic.docx 4.1, 4.5, 4.7, 4.14)
-- ---------------------------------------------------------------------
-- Овог/нэр ↔ full_name: нэг үсэгтэй овог → «Н.Саранчимэг», бүтэн овог → «Батын Сараа».
-- full_name-ийг шууд бичвэл (импорт, seed, бүртгэл) хоёр хэсэгт хуваана.
create function compose_name(last text, first text) returns text language sql immutable as $$
  select case when coalesce(btrim(last), '') = '' then btrim(first)
              when char_length(btrim(btrim(last), '.')) = 1 then btrim(btrim(last), '.') || '.' || btrim(first)
              else btrim(last) || ' ' || btrim(first) end
$$;
create function trg_users_names() returns trigger language plpgsql as $$
declare m text[];
begin
  if tg_op = 'INSERT' and new.first_name is null
     or tg_op = 'UPDATE' and new.full_name is distinct from old.full_name
        and new.first_name is not distinct from old.first_name and new.last_name is not distinct from old.last_name then
    m := regexp_match(btrim(new.full_name), '^(\S)\.\s*(.+)$');
    if m is null then m := regexp_match(btrim(new.full_name), '^(\S+)\s+(.+)$'); end if;
    if m is null then new.last_name := ''; new.first_name := btrim(new.full_name);
    else new.last_name := m[1]; new.first_name := m[2]; end if;
  end if;
  new.full_name := compose_name(new.last_name, new.first_name);
  return new;
end $$;
create trigger users_names before insert or update on users for each row execute function trg_users_names();

-- Нууц үг сэргээх: 30 мин, нэг удаа, зөвхөн хэш
create table password_resets (
  token_hash text        primary key,
  user_id    bigint      not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index password_resets_user_idx on password_resets (user_id, created_at desc);

-- Төгсөгчийн бүртгэлийн маягт: submitted → approved / returned (буцаахад тайлбар заавал); батлагдсаныг оюутан засахгүй
create table registrations (
  id                   bigint generated always as identity primary key,
  student_id           bigint      not null references users (id) on delete cascade,
  academic_year_id     bigint      not null references academic_years (id),
  phone                text        not null,
  thesis_type          text        not null references thesis_types (code),
  organization         text,
  interests            text        not null default '',
  skills               text        not null default '',
  team_note            text        not null default '',
  preferred_advisor_id bigint      references users (id),
  status               text        not null default 'submitted',
  comment              text,
  decided_by           bigint      references users (id),
  decided_at           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint registrations_uk         unique (student_id, academic_year_id),
  constraint registrations_status_chk check (status in ('submitted', 'approved', 'returned')),
  constraint registrations_return_chk check (status <> 'returned' or length(btrim(coalesce(comment, ''))) >= 3)
);
create trigger registrations_updated_at before update on registrations for each row execute function set_updated_at();
create trigger registrations_audit after insert or update or delete on registrations for each row execute function trg_audit();

-- Өөрийн үнэлгээ: оюутан өөрөө оруулна (infosys-д холболтгүй); босго хангаагүй бол хаахгүй, тэнхимд анхааруулна
create table self_assessments (
  student_id       bigint       not null references users (id) on delete cascade,
  academic_year_id bigint       not null references academic_years (id),
  credits          smallint     not null,
  gpa              numeric(3,2) not null,
  exam_score       smallint,                 -- null = нэгдсэн шалгалт өгөөгүй
  courses_done     jsonb        not null default '[]',  -- биелсэн холбоос хичээлийн кодууд
  updated_at       timestamptz  not null default now(),
  primary key (student_id, academic_year_id),
  constraint self_assessments_chk check (credits between 0 and 250 and gpa between 0 and 4
    and (exam_score is null or exam_score between 0 and 100) and jsonb_typeof(courses_done) = 'array')
);
create trigger self_assessments_updated_at before update on self_assessments for each row execute function set_updated_at();

-- Байгууллагын санал: IP-ийн хэшээр цагт 10 (serverless instance хооронд DB-ээр хуваалцана)
create table org_submissions (
  ip_hash    text        not null,
  created_at timestamptz not null default now()
);
create index org_submissions_idx on org_submissions (ip_hash, created_at);
