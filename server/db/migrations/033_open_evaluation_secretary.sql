-- Нарийн бичиг ч багш: материал илгээсэн төслийг үнэлж болно (032-ын дүрэмд secretary нэмнэ).
do $$
declare src text;
begin
  select pg_get_functiondef('trg_evaluations_guard'::regproc) into src;
  if position('''advisor'', ''reviewer'')' in src) = 0 then
    raise exception 'trg_evaluations_guard: 032-ын дүрэм олдсонгүй';
  end if;
  execute replace(src, 'role in (''advisor'', ''reviewer'')', 'role in (''advisor'', ''reviewer'', ''secretary'')');
end $$;
