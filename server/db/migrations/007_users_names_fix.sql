-- Овог/нэр (first_name) хоосон хуучин мөрийг шинэчлэхэд full_name null болж 500 өгч байсныг засна:
-- first_name хоосон бол үргэлж full_name-ээс задална; хуучин мөрүүдийг нэг удаа нөхнө.
create or replace function trg_users_names() returns trigger language plpgsql as $$
declare m text[];
begin
  if new.first_name is null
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

update users set first_name = null where first_name is null;
