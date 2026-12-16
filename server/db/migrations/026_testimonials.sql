-- Төгсөгч оюутны сэтгэгдэл ба доод курсийнханд өгөх зөвлөмж. Тэнхим (эрхлэгч, нарийн бичиг) нийтэлсний дараа нүүр хуудсанд харагдана.
create table testimonials (
  student_id       bigint      not null references users (id) on delete cascade,
  academic_year_id bigint      not null references academic_years (id) on delete cascade,
  body             text        not null,
  advice           text        not null default '',
  is_published     boolean     not null default false,
  updated_at       timestamptz not null default now(),
  primary key (student_id, academic_year_id),
  constraint testimonials_body_chk   check (length(btrim(body)) between 10 and 1500),
  constraint testimonials_advice_chk check (length(advice) <= 1500)
);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on testimonials from anon, authenticated;
  end if;
end $$;
