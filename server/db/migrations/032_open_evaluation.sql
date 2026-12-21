-- Тухайн үзлэгт материал илгээсэн төслийг ямар ч багш (advisor, reviewer эрх) үнэлж болно.
create or replace function trg_evaluations_guard() returns trigger language plpgsql as $$
declare
  v_missing int;
begin
  if (select code from milestones where id = new.milestone_id) = 'review' then
    raise exception 'Шүүмжийг reviews хүснэгтэд бүртгэнэ' using errcode = '23514';
  end if;
  -- P8: урьдчилсан хамгаалалтад тэнцээгүй (хойшилсон) төслийг эцсийн хамгаалалтад үнэлэхгүй
  if (select code from milestones where id = new.milestone_id) = 'final_defense' and project_postponed(new.project_id) then
    raise exception 'Төгсөлт хойшилсон тул эцсийн хамгаалалтад үнэлэх боломжгүй' using errcode = '23514';
  end if;
  if not exists (select 1 from projects where id = new.project_id and status = 'approved') then
    raise exception 'Батлагдаагүй төсөлд үнэлгээ өгөхгүй' using errcode = '23514';
  end if;
  if not exists (select 1 from committee_members where milestone_id = new.milestone_id and user_id = new.evaluator_id)
     and not exists (select 1 from projects where id = new.project_id and advisor_id = new.evaluator_id)
     and not exists (select 1 from users where id = new.evaluator_id and role = 'head' and is_active)
     and not (exists (select 1 from users where id = new.evaluator_id and role in ('advisor', 'reviewer') and is_active)
              and exists (select 1 from submissions where project_id = new.project_id and milestone_id = new.milestone_id)) then
    raise exception 'Үнэлэгч энэ үзлэгийн комисст ороогүй байна' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.status = 'draft' and coalesce(app_role(), '') <> 'secretary' then
    raise exception 'Илгээсэн үнэлгээг ноорог болгох эрхгүй' using errcode = '42501';
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    select count(*) into v_missing
      from criteria c
     where c.milestone_id = new.milestone_id and c.thesis_type = project_criteria_type(new.project_id, new.milestone_id)
       and not exists (select 1 from evaluation_scores s where s.evaluation_id = new.id and s.criterion_id = c.id);
    if v_missing > 0 then
      raise exception 'Илгээхийн өмнө бүх шалгуурт оноо өгнө үү (% дутуу)', v_missing using errcode = '23514';
    end if;
    new.submitted_at := now();
  end if;
  return new;
end $$;
