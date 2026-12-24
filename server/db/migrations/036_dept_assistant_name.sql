-- «Тэнхимийн зохицуулагч» → «Тэнхимийн туслах»: 016-ийн үүсгэсэн дансны нэр, албан тушаал (гараар солиогүй бол) ба trigger-ийн алдааны мессеж.
update users set full_name = 'Тэнхимийн Туслах' where role = 'dept_assistant' and full_name = 'Тэнхимийн Зохицуулагч';
update users set position = 'МСМТ-ийн туслах' where role = 'dept_assistant' and position = 'МСМТ-ийн зохицуулагч';

-- 028-ын аргаар: мессежтэй функцуудыг тодорхойлолтоор нь дахин үүсгэнэ (их биеийг хуулахгүй)
do $$
declare r record;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc ilike '%зохицуулагч%' loop
    execute replace(pg_get_functiondef(r.oid), 'зохицуулагч', 'туслах');
  end loop;
end $$;
