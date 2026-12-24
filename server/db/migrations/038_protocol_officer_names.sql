-- Эцсийн хамгаалалтын протокол: комиссын дарга, нарийн бичгийн нэрийг туслах гараар оруулна (хоосон бол комиссын бүрэлдэхүүнээс).
alter table defense_protocols
  add column chair_name     text,
  add column secretary_name text;
