-- Тэнхимийн зохицуулагчийн данс (эрх: dept_assistant) — жинхэнэ хамгаалалтын протоколыг хөтөлнө.
-- Ийм эрхтэй данс байхгүй үед л нэг удаа үүсгэнэ (давтан ажиллуулахад давхардахгүй). Анхны нууц үгийг нэвтэрсний дараа «Профайл»-аас солино.
-- Нэрийг (овог, нэр) профайлаас бодит хүний нэрээр солиход протоколын «ПРОТОКОЛ ХӨТӨЛСӨН:» хэсэгт тэр нэр гарна.
insert into users (email, password_hash, full_name, role, position)
select 'zohitsuulagch@ufe.edu.mn', '$2b$10$n6jTd3n5IoDOdqVdYu5MCOOa2NiuaiH448/d6OvzoeierbKhXw3L2', 'Тэнхимийн Зохицуулагч', 'dept_assistant', 'МСМТ-ийн зохицуулагч'
 where not exists (select 1 from users where role = 'dept_assistant')
   and not exists (select 1 from users where lower(email) = 'zohitsuulagch@ufe.edu.mn');

-- Алдааны мэдээг эрхийн шинэ нэрээр
create or replace function trg_defense_protocol_guard() returns trigger language plpgsql as $$
begin
  if app_role() is not null and app_role() <> 'dept_assistant' then
    raise exception 'Протоколыг зөвхөн тэнхимийн зохицуулагч хөтөлнө' using errcode = '42501';
  end if;
  if not exists (select 1 from milestones where id = new.milestone_id and code = 'final_defense') then
    raise exception 'Протокол зөвхөн жинхэнэ хамгаалалтад хөтлөгдөнө' using errcode = '23514';
  end if;
  return new;
end $$;
