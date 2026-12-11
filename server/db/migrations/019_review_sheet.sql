-- Шүүмжийн хуудас (тэнхимийн 4 загвар): сэдвийн төрөл бүрийн шалгуурын хувь (0–100) ба «үндсэн санаа, шийдлүүд» хэсэг.
-- score_percent = шалгууруудын дундаж («Шүүмжийн ерөнхий дүн»), API тооцож хадгална.
alter table reviews add column if not exists ideas text not null default '';
alter table reviews add column if not exists criteria jsonb not null default '[]';
alter table reviews add constraint reviews_criteria_chk check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 12);
