-- Оюутан сэдвийн сангаас сонгосон сэдвээ цуцлах хүсэлт: тэнхим (эрхлэгч, нарийн бичиг) зөвшөөрвөл төсөл устаж, сэдэв дахин нээгдэнэ.
alter table projects add column if not exists cancel_requested_at timestamptz;
alter table projects add column if not exists cancel_reason text;
alter table projects add constraint projects_cancel_reason_chk check (cancel_reason is null or length(cancel_reason) <= 1000);
