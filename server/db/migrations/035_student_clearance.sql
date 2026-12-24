-- Нарийн бичиг оюутан бүрээр гараар тэмдэглэнэ: судалгаа бөглөсөн, хураамж төлсөн, Turnitin, бүтээлийн санд оруулсан, дипломын дугаар
alter table users
  add column survey_done boolean not null default false,
  add column fee_paid    boolean not null default false,
  add column turnitin    boolean not null default false,
  add column repository  boolean not null default false,
  add column diploma     text;
