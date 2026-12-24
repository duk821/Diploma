-- Төгсөлтийн ажил: ЭЗС албанаас ромбо, диплом, тууз, төгсөлтийн хувцас авах бүртгэл («Ромбо, диплом, төгсөлтийн хувцас авах» загвар)
alter table users
  add column rombo_paid  boolean not null default false, -- Ромбо, дипломын төлбөр төлсөн эсэх
  add column rombo       boolean not null default false, -- Ромбо авах
  add column diploma_get boolean not null default false, -- Диплом авах
  add column sash        boolean not null default false, -- Тууз авах
  add column gown        boolean not null default false; -- Төгсөлтийн хувцас авах
