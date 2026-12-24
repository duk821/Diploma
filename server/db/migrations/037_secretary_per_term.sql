-- Нарийн бичиг улирал бүрээр: томилогдсон багш нарийн бичгийн эрхийг зөвхөн тэр улирал идэвхтэй үед авна (auth guard-ийн EFFECTIVE_ROLE).
-- Өмнө томилгоогоор «secretary» болсон багшийг «advisor» болгоно. Аль ч улиралд томилогдоогүй нарийн бичгийн данс (тэнхимийн нийтлэг данс) хөндөгдөхгүй.
update users set role = 'advisor'
 where role = 'secretary'
   and id in (select secretary_id from academic_years where secretary_id is not null);
