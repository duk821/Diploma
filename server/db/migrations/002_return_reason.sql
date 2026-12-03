-- #7: нарийн бичиг илгээсэн үнэлгээ/шүүмжийг шалтгаантай буцаана; үнэлэгч form дээрээ шалтгааныг харна.
alter table evaluations add column return_reason text;
alter table reviews     add column return_reason text;
