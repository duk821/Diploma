-- Тэнхимийн зохицуулагчийн анхны нууц үгийг 12345678 болгоно (016 өмнө нь хэрэгжсэн DB-д).
-- Зөвхөн анхны (өөрчлөгдөөгүй) нууц үгтэй үед солино — хэрэглэгч профайлаас сольсон бол хөндөхгүй.
update users set password_hash = '$2b$10$n6jTd3n5IoDOdqVdYu5MCOOa2NiuaiH448/d6OvzoeierbKhXw3L2'
 where lower(email) = 'zohitsuulagch@ufe.edu.mn' and password_hash = '$2b$10$8GRjkEP/AYrhNnnvMbXMn.lfJy/1T6l4FbRb3enrMuy0rnsrLin4G';
