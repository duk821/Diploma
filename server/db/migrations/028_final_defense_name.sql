-- «Жинхэнэ хамгаалалт» → «Эцсийн хамгаалалт» (тэнхимийн шийдвэр, 2026-12): үе шатын нэр ба trigger-ийн алдааны мессеж.
update milestones set name = 'Эцсийн хамгаалалт' where name = 'Жинхэнэ хамгаалалт';

-- Мессежтэй функцуудыг тодорхойлолтоор нь дахин үүсгэнэ (их биеийг хуулахгүй)
do $$
declare r record;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc ilike '%жинхэнэ хамгаалалт%' loop
    execute replace(replace(pg_get_functiondef(r.oid), 'жинхэнэ хамгаалалт', 'эцсийн хамгаалалт'), 'Жинхэнэ хамгаалалт', 'Эцсийн хамгаалалт');
  end loop;
end $$;
