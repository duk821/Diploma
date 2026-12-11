-- Идэвхтэй улиралд нарийн бичгээр томилогдсон багшийн эрхийг нарийн бичиг болгоно
-- (эрх шилжүүлэх код ажиллахаас өмнө хийгдсэн томилгоо).
update users u set role = 'secretary'
  from academic_years y
 where y.is_active and y.secretary_id = u.id and u.role = 'advisor';
