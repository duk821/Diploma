-- Цагийн тооцоо: систем «Үзлэгийн тохиргоо»-ны хувь × оролцоогоор тооцоолно; нарийн бичиг нүд бүрийг гараар засаж болно.
-- Бүтэц: { "<user_id>": { "<багана>": тоо | null } }  — null = автомат утгыг 0 болгоно гэсэн үг биш, засварыг арилгана (хадгалахгүй).
alter table final_reports add column if not exists workload_overrides jsonb not null default '{}';
alter table final_reports add constraint final_reports_overrides_chk check (jsonb_typeof(workload_overrides) = 'object');
