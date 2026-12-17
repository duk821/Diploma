-- Шалгуургүй дипломын төрөл: тухайн үе шатанд өөрийн төрлийн шалгуургүй төсөл үе шатны үндсэн шалгуураар
-- (хамгийн олон шалгууртай төрөл) үнэлэгдэнэ. AI шалгалт, үнэлгээний маягт, trigger, онооны view бүгд энэ функцээр.
create or replace function criteria_type(p_milestone bigint, p_type text) returns text language sql stable as $$
  select case when exists (select 1 from criteria where milestone_id = p_milestone and thesis_type = p_type) then p_type
              else (select thesis_type from criteria where milestone_id = p_milestone
                     group by thesis_type order by count(*) desc, thesis_type limit 1) end
$$;

create or replace function project_criteria_type(p_project bigint, p_milestone bigint) returns text language sql stable as $$
  select criteria_type(p_milestone, t.thesis_type) from projects p join topics t on t.id = p.topic_id where p.id = p_project
$$;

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
     and not exists (select 1 from users where id = new.evaluator_id and role = 'head' and is_active) then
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

create or replace function trg_evaluation_scores_guard() returns trigger language plpgsql as $$
declare
  v_max       numeric;
  v_crit_ms   bigint;
  v_crit_type text;
  v_eval_ms   bigint;
  v_proj_type text;
  v_open      boolean;
begin
  select c.max_score, c.milestone_id, c.thesis_type into v_max, v_crit_ms, v_crit_type
    from criteria c where c.id = new.criterion_id;
  select e.milestone_id, project_criteria_type(e.project_id, e.milestone_id), m.is_open into v_eval_ms, v_proj_type, v_open
    from evaluations e
    join milestones m on m.id = e.milestone_id
   where e.id = new.evaluation_id;
  if v_crit_ms <> v_eval_ms or v_crit_type <> v_proj_type then
    raise exception 'Шалгуур энэ үнэлгээнд хамаарахгүй' using errcode = '23514';
  end if;
  if new.score > v_max then
    raise exception 'Оноо шалгуурын дээд оноо (%)-оос хэтэрсэн', v_max using errcode = '23514';
  end if;
  if not v_open and coalesce(app_role(), '') <> 'secretary' then
    raise exception 'Үзлэг хаагдсан тул оноо өөрчлөх боломжгүй' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace view v_evaluator_totals as
select e.id           as evaluation_id,
       e.project_id,
       e.milestone_id,
       e.evaluator_id,
       sum(s.score)   as total,
       (select sum(c.max_score)
          from criteria c
         where c.milestone_id = e.milestone_id and c.thesis_type = project_criteria_type(e.project_id, e.milestone_id)) as max_total
  from evaluations e
  join evaluation_scores s on s.evaluation_id = e.id
 where e.status = 'submitted'
 group by e.id;
