-- /settings: төгсөлтийн нарийн бичиг, шүүмжийн хугацаа, цагийн тооцооны хувь (A-8); үзлэгийн заавар; шалгуурын AI шаардлага.
alter table academic_years add column secretary_id bigint references users (id);
alter table academic_years add column review_days_before smallint not null default 3;
alter table academic_years add column workload_rates jsonb not null default '{}';
alter table academic_years add constraint academic_years_review_days_chk check (review_days_before between 0 and 30);
alter table academic_years add constraint academic_years_rates_chk check (jsonb_typeof(workload_rates) = 'object');
alter table milestones add column instructions text not null default '';
alter table criteria add column description text not null default '';
