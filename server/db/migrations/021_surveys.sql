-- Санал асуулга (тэнхимийн эрхлэгч): улирал бүр төгсөгч оюутан, багш нараас дипломын ажил, хариуцсан ажлын талаар.
-- questions: [{ "text": "...", "kind": "rating" | "text" }]; answers: асуулт бүрийн хариулт ижил дарааллаар (1–5 эсвэл текст).
create table surveys (
  id               bigint generated always as identity primary key,
  academic_year_id bigint      not null references academic_years (id) on delete cascade,
  title            text        not null,
  audience         text        not null,
  questions        jsonb       not null,
  is_open          boolean     not null default true,
  created_by       bigint      references users (id),
  created_at       timestamptz not null default now(),
  constraint surveys_audience_chk  check (audience in ('student', 'teacher')),
  constraint surveys_questions_chk check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 30)
);

create table survey_responses (
  survey_id  bigint      not null references surveys (id) on delete cascade,
  user_id    bigint      not null references users (id) on delete cascade,
  answers    jsonb       not null,
  created_at timestamptz not null default now(),
  primary key (survey_id, user_id),
  constraint survey_responses_answers_chk check (jsonb_typeof(answers) = 'array')
);

-- Эрхлэгч нарийн бичгийн ажлыг хянахын тулд түүний хийдэг хүснэгтүүдийг аудитад нэмнэ
create trigger milestones_audit        after insert or update or delete on milestones        for each row execute function trg_audit();
create trigger committee_members_audit after insert or update or delete on committee_members for each row execute function trg_audit();
create trigger schedule_slots_audit    after insert or update or delete on schedule_slots    for each row execute function trg_audit();
create trigger final_reports_audit     after insert or update or delete on final_reports     for each row execute function trg_audit();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on surveys, survey_responses from anon, authenticated;
  end if;
end $$;
