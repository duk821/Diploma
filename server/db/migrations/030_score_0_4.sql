-- Шалгуур бүрийн авах оноо тогтмол 0–4. Оноо аль хэдийн өгсөн багц (үе шат × төрөл) болон тулгасан/батлагдсан улирлыг
-- хөндөхгүй: тэдгээрийн дүн өөрчлөгдөхгүй (маягт ямар ч дээд онооноос 0–4 түвшин рүү хөрвүүлнэ).
alter table criteria alter column max_score set default 4;

create temp table unscored_criteria on commit drop as
select c.id, c.max_score
  from criteria c
  join milestones m on m.id = c.milestone_id
  join academic_years y on y.id = m.academic_year_id and y.grade_status = 'open'
 where c.max_score <> 4
   and not exists (select 1 from criteria x join evaluation_scores s on s.criterion_id = x.id
                    where x.milestone_id = c.milestone_id and x.thesis_type = c.thesis_type);

update rubric_levels r set min_score = r.min_score * 4 / u.max_score, max_score = r.max_score * 4 / u.max_score
  from unscored_criteria u where u.id = r.criterion_id;
update criteria c set max_score = 4 from unscored_criteria u where u.id = c.id;
