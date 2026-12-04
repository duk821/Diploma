-- Гадны комиссын гишүүн: зөвхөн жинхэнэ хамгаалалтад, системд нэвтрэхгүй (users.is_active = false, role = 'external').
-- Үнэлгээг холбоос/QR-ээр нээгдэх нийтийн маягтаар өгнө; evaluations-д бичигдэж комиссын дундажид орно.

alter type user_role add value if not exists 'external';

create table external_links (
  user_id      bigint      primary key references users (id) on delete cascade,
  milestone_id bigint      not null references milestones (id) on delete cascade,
  token        text        not null unique,
  is_active    boolean     not null default true,
  created_by   bigint      references users (id),
  created_at   timestamptz not null default now()
);
create index external_links_milestone_idx on external_links (milestone_id);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on external_links from anon, authenticated;
  end if;
end $$;
