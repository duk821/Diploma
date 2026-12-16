-- Нэршил: «Удирдагч» → «Ментор багш» (тэнхимийн эрхлэгчийн шийдвэр, 2026-12). Хэрэглэгчид харагдах DB алдааны мессежийг шинэчилнэ.
-- Функцийн биеийг давтан бичихгүйн тулд одоогийн тодорхойлолтоос текстээр сольж дахин үүсгэнэ.
do $$
declare f text;
begin
  foreach f in array array['trg_projects_guard()', 'trg_reviews_guard()', 'decide_project(bigint, decision_type, text, bigint, bigint)'] loop
    execute replace(replace(pg_get_functiondef(f::regprocedure), 'Удирдагч', 'Ментор багш'), 'удирдагч', 'ментор багш');
  end loop;
end $$;
