-- Тэнхимийн туслах (dept_assistant): жинхэнэ хамгаалалтын протоколыг хөтөлнө.
-- Шинэ enum утгыг нэмсэн транзакцад ашиглах боломжгүй тул тусдаа migration (ашиглалт нь 015-д).
alter type user_role add value if not exists 'dept_assistant';
