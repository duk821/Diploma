-- Сэдвийн хэлэлцүүлэг уулзалтгүйгээр: багш бүр «хэлэлцүүлэгт» (proposed) сэдэвт зөвшөөрөх / сайжруулах / татгалзах санал өгнө.
-- Дүн бүх багшид харагдана; зөвшөөрсөн нь ≥70% бол UI ялгаж харуулна. Эцсийн нийтлэх/батлах шийдвэр тэнхимд хэвээр.
create table topic_votes (
  topic_id   bigint      not null references topics (id) on delete cascade,
  user_id    bigint      not null references users (id) on delete cascade,
  vote       text        not null,
  comment    text        not null default '',
  updated_at timestamptz not null default now(),
  primary key (topic_id, user_id),
  constraint topic_votes_vote_chk    check (vote in ('approve', 'revise', 'reject')),
  constraint topic_votes_comment_chk check (length(comment) <= 2000)
);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on topic_votes from anon, authenticated;
  end if;
end $$;
