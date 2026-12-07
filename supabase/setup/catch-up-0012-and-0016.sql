-- Omnacare Administrative: catch-up for a database that missed 0012_team.sql, then 1.4.0 (0016).
-- 0012 as written, except the access_log check keeps 0015's actions; then 0015's newer patient_clinical_record()
-- and backup_restricted_data() again (0012 would otherwise replace them with older versions); then 0016.
-- Run through supabase/setup/update-catch-up-0012.sql only.

-- Omnacare Administrative, phase 1: team case notes
--   * case_conferences: a team meeting about one patient: date, who attended (staff, plus others such as family or a
--     case manager), discussion and decisions. Written as a draft by one clinician (private to them, like notes), then
--     finalised: permanent from then on.
--   * case_actions: the actions agreed at a conference, per discipline, with who does it and by when. Once the
--     conference is finalised, only "done" can change.
--   * Clinical: no table grants; read through patient_clinical_record() (logged) and my_open_actions(); written through
--     the functions below. Every change is in the audit log, flagged clinical.

create table public.case_conferences (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id),
  held_on      date not null default current_date,
  attendees    uuid[] not null default '{}',                  -- staff who were there
  others       text check (length(others) <= 300),            -- e.g. "Mrs Ndlovu (daughter), Discovery case manager"
  discussion   text not null default '' check (length(discussion) <= 8000),
  decisions    text check (length(decisions) <= 4000),
  author       uuid not null default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  finalised_at timestamptz
);
create index on public.case_conferences (patient_id, held_on desc);

create table public.case_actions (
  id            uuid primary key default gen_random_uuid(),
  conference_id uuid not null references public.case_conferences (id) on delete cascade,
  patient_id    uuid not null references public.patients (id),
  position      smallint not null default 0,
  description   text not null check (btrim(description) <> '' and length(description) <= 500),
  discipline    text check (discipline in ('physiotherapy', 'occupational_therapy', 'speech_therapy', 'audiology', 'speech_audiology',
                                           'medicine', 'dietetics', 'psychology', 'nursing', 'other')),
  assigned_to   uuid references public.staff (user_id),
  due_on        date,
  done_at       timestamptz,
  done_by       uuid references auth.users (id)
);
create index on public.case_actions (assigned_to) where done_at is null;

-- A finalised conference is permanent
create or replace function public.guard_case_conference()
returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.finalised_at is not null then
    raise exception 'A finalised case conference cannot be changed or deleted. Record a new one.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and (new.author <> old.author or new.patient_id <> old.patient_id) then
    raise exception 'A case conference''s author and patient cannot be changed';
  end if;
  if new.finalised_at is not null then
    if btrim(new.discussion) = '' then raise exception 'Write what was discussed before finalising'; end if;
    new.finalised_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger guard_case_conference before insert or update or delete on public.case_conferences
  for each row execute function public.guard_case_conference();

-- Actions of a finalised conference: only done_at / done_by may change
create or replace function public.guard_case_action()
returns trigger language plpgsql as $$
declare
  v_final timestamptz;
begin
  select finalised_at into v_final from public.case_conferences where id = coalesce(new.conference_id, old.conference_id);
  if v_final is not null then
    if tg_op <> 'UPDATE' or (to_jsonb(new) - 'done_at' - 'done_by') <> (to_jsonb(old) - 'done_at' - 'done_by') then
      raise exception 'The actions of a finalised case conference cannot be changed, only ticked off';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_case_action before insert or update or delete on public.case_actions
  for each row execute function public.guard_case_action();

create trigger audit after insert or update or delete on public.case_conferences for each row execute function public.write_audit_log('clinical');
create trigger audit after insert or update or delete on public.case_actions     for each row execute function public.write_audit_log('clinical');
alter table public.case_conferences enable row level security;   -- no policies and no grants: functions only
alter table public.case_actions     enable row level security;

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme',
                    'create_report', 'send_report', 'view_actions', 'create_funder_report', 'send_funder_report'));

-- Create (p_id null) or edit a draft. p_actions replaces the action list: [{description, discipline, assigned_to, due_on}, …]
create or replace function public.save_conference(
  p_id uuid, p_patient_id uuid, p_held_on date, p_attendees uuid[], p_others text, p_discussion text, p_decisions text, p_actions jsonb)
returns public.case_conferences
language plpgsql security definer set search_path = public
as $$
declare
  v_c public.case_conferences;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if coalesce(p_held_on, current_date) > current_date then
    raise exception 'A case conference cannot be dated in the future';
  end if;
  if exists (select 1 from unnest(coalesce(p_attendees, '{}')) a where a not in (select user_id from public.staff)) then
    raise exception 'Attendees must be staff members';
  end if;
  if p_actions is not null and jsonb_typeof(p_actions) <> 'array' then
    raise exception 'Actions must be a list';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_actions, '[]')) x
             where nullif(x ->> 'assigned_to', '') is not null and (x ->> 'assigned_to')::uuid not in (select user_id from public.staff)) then
    raise exception 'Actions can only be given to staff members';
  end if;

  if p_id is null then
    insert into public.case_conferences (patient_id, held_on, attendees, others, discussion, decisions)
    values (p_patient_id, coalesce(p_held_on, current_date), coalesce(p_attendees, '{}'), nullif(btrim(p_others), ''),
            coalesce(p_discussion, ''), nullif(btrim(p_decisions), ''))
    returning * into v_c;
  else
    select * into v_c from public.case_conferences where id = p_id for update;
    if not found or v_c.author <> auth.uid() or v_c.patient_id <> p_patient_id then
      raise exception 'Only the person who started a case conference can edit it';
    end if;
    update public.case_conferences
    set held_on = coalesce(p_held_on, held_on), attendees = coalesce(p_attendees, '{}'), others = nullif(btrim(p_others), ''),
        discussion = coalesce(p_discussion, ''), decisions = nullif(btrim(p_decisions), '')
    where id = p_id
    returning * into v_c;   -- the trigger refuses if it is finalised
    delete from public.case_actions where conference_id = p_id;
  end if;

  insert into public.case_actions (conference_id, patient_id, position, description, discipline, assigned_to, due_on)
  select v_c.id, p_patient_id, (ord - 1)::smallint, btrim(x ->> 'description'), nullif(x ->> 'discipline', ''),
         nullif(x ->> 'assigned_to', '')::uuid, nullif(x ->> 'due_on', '')::date
  from jsonb_array_elements(coalesce(p_actions, '[]')) with ordinality as a(x, ord)
  where btrim(coalesce(x ->> 'description', '')) <> '';
  return v_c;
end;
$$;

create or replace function public.finalise_conference(p_id uuid)
returns public.case_conferences
language plpgsql security definer set search_path = public
as $$
declare
  v_c public.case_conferences;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_c from public.case_conferences where id = p_id for update;
  if not found or v_c.author <> auth.uid() then
    raise exception 'Only the person who started a case conference can finalise it';
  end if;
  update public.case_conferences set finalised_at = now() where id = p_id returning * into v_c;
  return v_c;
end;
$$;

create or replace function public.delete_draft_conference(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_c public.case_conferences;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_c from public.case_conferences where id = p_id for update;
  if not found or v_c.author <> auth.uid() then
    raise exception 'Only the person who started a case conference can delete the draft';
  end if;
  delete from public.case_conferences where id = p_id;   -- the trigger refuses if it is finalised
end;
$$;

-- Tick an action off (or back on). Any clinician may: the team shares the work.
create or replace function public.set_action_done(p_id uuid, p_done boolean)
returns public.case_actions
language plpgsql security definer set search_path = public
as $$
declare
  v_a public.case_actions;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select a.* into v_a from public.case_actions a join public.case_conferences c on c.id = a.conference_id
  where a.id = p_id and c.finalised_at is not null;
  if not found then
    raise exception 'Action not found, or its case conference isn''t finalised yet';
  end if;
  update public.case_actions
  set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
  where id = p_id
  returning * into v_a;
  return v_a;
end;
$$;

-- The signed-in clinician's open actions across patients (for Today). Logged once per look.
create or replace function public.my_open_actions()
returns table (id uuid, patient_id uuid, patient_name text, file_no text, description text, discipline text, due_on date, held_on date)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if exists (select 1 from public.case_actions a join public.case_conferences c on c.id = a.conference_id
             where a.assigned_to = auth.uid() and a.done_at is null and c.finalised_at is not null) then
    insert into public.access_log (patient_id, action, detail) values (null, 'view_actions', 'My open actions');
  end if;
  return query
    select a.id, a.patient_id, p.first_name || ' ' || p.last_name, p.file_no, a.description, a.discipline, a.due_on, c.held_on
    from public.case_actions a
    join public.case_conferences c on c.id = a.conference_id
    join public.patients p on p.id = a.patient_id
    where a.assigned_to = auth.uid() and a.done_at is null and c.finalised_at is not null
    order by a.due_on nulls last, c.held_on;
end;
$$;

revoke execute on function public.save_conference(uuid, uuid, date, uuid[], text, text, text, jsonb) from public, anon;
revoke execute on function public.finalise_conference(uuid) from public, anon;
revoke execute on function public.delete_draft_conference(uuid) from public, anon;
revoke execute on function public.set_action_done(uuid, boolean) from public, anon;
revoke execute on function public.my_open_actions() from public, anon;
grant execute on function public.save_conference(uuid, uuid, date, uuid[], text, text, text, jsonb) to authenticated;
grant execute on function public.finalise_conference(uuid) to authenticated;
grant execute on function public.delete_draft_conference(uuid) to authenticated;
grant execute on function public.set_action_done(uuid, boolean) to authenticated;
grant execute on function public.my_open_actions() to authenticated;

-- The clinical record now includes case conferences (finalised, plus your own drafts) with their actions
create or replace function public.patient_clinical_record(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  perform public.log_access(p_patient_id, 'view_clinical_record');

  select jsonb_build_object(
    'summary', (select to_jsonb(pc) from public.patient_clinical pc where pc.patient_id = p_patient_id),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(n) || jsonb_build_object('author_name', s.display_name, 'author_discipline', s.discipline)
                       order by n.created_at desc)
      from public.clinical_notes n left join public.staff s on s.user_id = n.author
      where n.patient_id = p_patient_id
        and (n.signed_at is not null or n.author = auth.uid())   -- others' unsigned drafts stay private
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(to_jsonb(tp) || jsonb_build_object('author_name', (select display_name from public.staff where user_id = tp.created_by), 'sessions_done', (
               select count(*) from public.encounters e
               where e.patient_id = tp.patient_id
                 and (e.seen_at at time zone 'Africa/Johannesburg')::date between tp.started_on and coalesce(tp.ended_on, 'infinity'::date)))
             order by (tp.status = 'active') desc, tp.started_on desc, tp.created_at desc)
      from public.treatment_plans tp where tp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'measures', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at)
      from public.outcome_measures m where m.patient_id = p_patient_id
    ), '[]'::jsonb),
    'programmes', coalesce((
      select jsonb_agg(to_jsonb(hp) || jsonb_build_object('items', coalesce((
               select jsonb_agg(to_jsonb(i) order by i.position) from public.home_programme_items i where i.programme_id = hp.id
             ), '[]'::jsonb))
             order by (hp.status = 'active') desc, hp.created_at desc)
      from public.home_programmes hp where hp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'conferences', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
               'author_name', (select display_name from public.staff where user_id = c.author),
               'attendee_names', (select coalesce(jsonb_agg(s.display_name order by s.display_name), '[]'::jsonb) from public.staff s where s.user_id = any (c.attendees)),
               'actions', coalesce((
                 select jsonb_agg(to_jsonb(a) || jsonb_build_object('assigned_name', (select display_name from public.staff where user_id = a.assigned_to))
                                  order by a.position)
                 from public.case_actions a where a.conference_id = c.id), '[]'::jsonb))
             order by c.held_on desc, c.created_at desc)
      from public.case_conferences c
      where c.patient_id = p_patient_id and (c.finalised_at is not null or c.author = auth.uid())   -- others' drafts stay private
    ), '[]'::jsonb),
    'letters', coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at desc)
      from public.report_letters rl where rl.patient_id = p_patient_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Backups made by a clinician-admin include finalised case conferences and their actions
create or replace function public.backup_restricted_data()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_clinical boolean := public.is_clinician();
  v_result   jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can make a backup';
  end if;

  select jsonb_build_object(
    'includes_clinical', v_clinical,
    'documents', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.uploaded_at)
      from public.documents d
      where v_clinical or not public.is_clinical_kind(d.kind)
    ), '[]'::jsonb),
    'patient_clinical', case when v_clinical then coalesce((select jsonb_agg(to_jsonb(c) order by c.patient_id) from public.patient_clinical c), '[]'::jsonb) end,
    -- Signed notes only: unsigned drafts are private to their author
    'clinical_notes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at) from public.clinical_notes n where n.signed_at is not null
    ), '[]'::jsonb) end,
    'treatment_plans', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(tp) order by tp.created_at) from public.treatment_plans tp
    ), '[]'::jsonb) end,
    'outcome_measures', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at) from public.outcome_measures m
    ), '[]'::jsonb) end,
    'home_programmes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(hp) order by hp.created_at) from public.home_programmes hp
    ), '[]'::jsonb) end,
    'home_programme_items', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(i) order by i.programme_id, i.position) from public.home_programme_items i
    ), '[]'::jsonb) end,
    'report_letters', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at) from public.report_letters rl
    ), '[]'::jsonb) end,
    'case_conferences', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(c) order by c.held_on, c.created_at) from public.case_conferences c where c.finalised_at is not null
    ), '[]'::jsonb) end,
    'case_actions', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(a) order by a.conference_id, a.position) from public.case_actions a
      join public.case_conferences c on c.id = a.conference_id where c.finalised_at is not null
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from (
         select patient_id from public.clinical_notes where signed_at is not null
         union select patient_id from public.treatment_plans
         union select patient_id from public.outcome_measures
         union select patient_id from public.home_programmes
         union select patient_id from public.report_letters
         union select patient_id from public.case_conferences where finalised_at is not null) x)));
  end if;
  return v_result;
end;
$$;

-- ---- 0015's current versions of the functions 0012 replaces ----
create or replace function public.patient_clinical_record(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  perform public.log_access(p_patient_id, 'view_clinical_record');

  select jsonb_build_object(
    'summary', (select to_jsonb(pc) from public.patient_clinical pc where pc.patient_id = p_patient_id),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(n) || jsonb_build_object('author_name', s.display_name, 'author_discipline', s.discipline)
                       order by n.created_at desc)
      from public.clinical_notes n left join public.staff s on s.user_id = n.author
      where n.patient_id = p_patient_id
        and (n.signed_at is not null or n.author = auth.uid())   -- others' unsigned drafts stay private
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(to_jsonb(tp) || jsonb_build_object('author_name', (select display_name from public.staff where user_id = tp.created_by), 'sessions_done', (
               select count(*) from public.encounters e
               where e.patient_id = tp.patient_id
                 and (e.seen_at at time zone 'Africa/Johannesburg')::date between tp.started_on and coalesce(tp.ended_on, 'infinity'::date)))
             order by (tp.status = 'active') desc, tp.started_on desc, tp.created_at desc)
      from public.treatment_plans tp where tp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'measures', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at)
      from public.outcome_measures m where m.patient_id = p_patient_id
    ), '[]'::jsonb),
    'programmes', coalesce((
      select jsonb_agg(to_jsonb(hp) || jsonb_build_object('items', coalesce((
               select jsonb_agg(to_jsonb(i) order by i.position) from public.home_programme_items i where i.programme_id = hp.id
             ), '[]'::jsonb))
             order by (hp.status = 'active') desc, hp.created_at desc)
      from public.home_programmes hp where hp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'conferences', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
               'author_name', (select display_name from public.staff where user_id = c.author),
               'attendee_names', (select coalesce(jsonb_agg(s.display_name order by s.display_name), '[]'::jsonb) from public.staff s where s.user_id = any (c.attendees)),
               'actions', coalesce((
                 select jsonb_agg(to_jsonb(a) || jsonb_build_object('assigned_name', (select display_name from public.staff where user_id = a.assigned_to))
                                  order by a.position)
                 from public.case_actions a where a.conference_id = c.id), '[]'::jsonb))
             order by c.held_on desc, c.created_at desc)
      from public.case_conferences c
      where c.patient_id = p_patient_id and (c.finalised_at is not null or c.author = auth.uid())   -- others' drafts stay private
    ), '[]'::jsonb),
    'funder_reports', coalesce((
      select jsonb_agg(to_jsonb(fr) order by fr.created_at desc)
      from public.funder_reports fr where fr.patient_id = p_patient_id
    ), '[]'::jsonb),
    'letters', coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at desc)
      from public.report_letters rl where rl.patient_id = p_patient_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.backup_restricted_data()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_clinical boolean := public.is_clinician();
  v_result   jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can make a backup';
  end if;

  select jsonb_build_object(
    'includes_clinical', v_clinical,
    'documents', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.uploaded_at)
      from public.documents d
      where v_clinical or not public.is_clinical_kind(d.kind)
    ), '[]'::jsonb),
    'patient_clinical', case when v_clinical then coalesce((select jsonb_agg(to_jsonb(c) order by c.patient_id) from public.patient_clinical c), '[]'::jsonb) end,
    -- Signed notes only: unsigned drafts are private to their author
    'clinical_notes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at) from public.clinical_notes n where n.signed_at is not null
    ), '[]'::jsonb) end,
    'treatment_plans', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(tp) order by tp.created_at) from public.treatment_plans tp
    ), '[]'::jsonb) end,
    'outcome_measures', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at) from public.outcome_measures m
    ), '[]'::jsonb) end,
    'home_programmes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(hp) order by hp.created_at) from public.home_programmes hp
    ), '[]'::jsonb) end,
    'home_programme_items', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(i) order by i.programme_id, i.position) from public.home_programme_items i
    ), '[]'::jsonb) end,
    'report_letters', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at) from public.report_letters rl
    ), '[]'::jsonb) end,
    'funder_reports', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(fr) order by fr.created_at) from public.funder_reports fr
    ), '[]'::jsonb) end,
    'case_conferences', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(c) order by c.held_on, c.created_at) from public.case_conferences c where c.finalised_at is not null
    ), '[]'::jsonb) end,
    'case_actions', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(a) order by a.conference_id, a.position) from public.case_actions a
      join public.case_conferences c on c.id = a.conference_id where c.finalised_at is not null
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from (
         select patient_id from public.clinical_notes where signed_at is not null
         union select patient_id from public.treatment_plans
         union select patient_id from public.outcome_measures
         union select patient_id from public.home_programmes
         union select patient_id from public.report_letters
         union select patient_id from public.case_conferences where finalised_at is not null
         union select patient_id from public.funder_reports) x)));
  end if;
  return v_result;
end;
$$;

-- ---- 0016 ----
-- Omnacare Administrative, phase 4: the patient master (Raju's sheet)
--   Omnacare keeps one row per patient per discipline: the therapist, sessions allocated and done, the PMB
--   authorisation, and an 8-step status checklist from consent to authorisation received. That row is a *case* here.
--
--   * cases: a patient in one discipline. Therapist, start date, active, session length and sessions per week,
--     diagnosis and ICD-10, the PMB authorisation (an authorisations row, so warnings and funder reports keep working),
--     sessions allocated and done before the system when there's no authorisation (cash patients), the 8 status
--     dates, commission (yes/no), assessment invoice (pending / invoiced / complete) and a short note.
--     Administrative: any staff member reads and writes; never deleted (set inactive). Saved with save_case(), which
--     creates or updates the linked authorisation in the same step.
--   * case_overview(): every case (of one patient, or all) with the patient's details, the authorisation, sessions
--     completed (before the system + visits recorded here by a clinician of that discipline), the balance and the
--     checklist's % complete. Feeds the patient page, the master list and its Excel export.
--   * patients: town, payment type (medical aid / cash / EFT), cash rate; a file number can be typed in when the
--     patient is registered (otherwise the next OC- number), and is never reused.
--   * Documents: new kinds for authorisation letters and medical aid applications (administrative) and clinical
--     information sheets (clinical, clinicians only).
--   * practice_settings.use_accounting: Omnacare doesn't use billing, expenses or the tax pack, so the app hides them.
--     Nothing is deleted; switch it on in Settings to bring them back.

-- ---------------------------------------------------------------------------
-- Accounting switch
-- ---------------------------------------------------------------------------

alter table public.practice_settings add column use_accounting boolean not null default true;
update public.practice_settings set use_accounting = false where id = 1;   -- Omnacare: records and clients, no accounting

-- ---------------------------------------------------------------------------
-- Patients: town, payment type, cash rate; file numbers typed in
-- ---------------------------------------------------------------------------

alter table public.patients
  add column town text check (length(town) <= 80),
  add column payment_type text check (payment_type in ('medical_aid', 'cash', 'eft')),
  add column cash_rate_cents bigint check (cash_rate_cents >= 0);

create or replace function public.patients_file_no()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_prefix text := (select file_prefix from public.practice_settings where id = 1);
begin
  if tg_op = 'INSERT' then
    if nullif(btrim(coalesce(new.file_no, '')), '') is not null then
      -- typed in at registration (their own numbering)
      new.file_no := upper(btrim(new.file_no));
      if length(new.file_no) > 30 then
        raise exception 'A file number can be at most 30 characters';
      end if;
      if exists (select 1 from public.patients where upper(file_no) = new.file_no) then
        raise exception 'File number % is already used by another patient', new.file_no;
      end if;
    else
      -- the next number, skipping any that were typed in by hand
      loop
        new.file_no := public.pad_number(v_prefix, public.next_counter('patient_file'), 5);
        exit when not exists (select 1 from public.patients where upper(file_no) = upper(new.file_no));
      end loop;
    end if;
  elsif new.file_no is distinct from old.file_no then
    raise exception 'A patient''s file number cannot be changed';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Document kinds
-- ---------------------------------------------------------------------------

alter type public.document_kind add value if not exists 'authorisation_letter';
alter type public.document_kind add value if not exists 'ma_application';
alter type public.document_kind add value if not exists 'clinical_info_sheet';

-- Compared as text, so this also works in the same transaction that adds the new values
create or replace function public.is_clinical_kind(k public.document_kind)
returns boolean language sql immutable
as $$ select k::text not in ('id_document', 'medical_aid_card', 'consent_form', 'other_admin', 'authorisation_letter', 'ma_application') $$;

-- ---------------------------------------------------------------------------
-- Cases: a patient in one discipline
-- ---------------------------------------------------------------------------

create table public.cases (
  id                  uuid primary key default gen_random_uuid(),
  patient_id          uuid not null references public.patients (id),
  discipline          text not null check (discipline in ('physiotherapy', 'occupational_therapy', 'speech_therapy', 'audiology', 'speech_audiology',
                                                          'medicine', 'dietetics', 'psychology', 'nursing', 'other')),
  therapist_id        uuid references public.staff (user_id),
  start_date          date not null default current_date,
  active              boolean not null default true,
  session_minutes     smallint check (session_minutes between 5 and 480),
  sessions_per_week   numeric(3, 1) check (sessions_per_week > 0 and sessions_per_week <= 14),
  diagnosis           text check (length(diagnosis) <= 200),
  icd10_codes         text[] not null default '{}',
  authorisation_id    uuid unique references public.authorisations (id),   -- the PMB authorisation, if any
  sessions_allocated  int check (sessions_allocated between 0 and 500),    -- without an authorisation (e.g. cash)
  sessions_previous   int not null default 0 check (sessions_previous >= 0),
  consent_on          date,
  sos_on              date,
  fa_on               date,
  amtp_draft_on       date,
  ma_app_on           date,
  amtp_final_on       date,
  pmb_submitted_on    date,
  auth_received_on    date,
  commission          boolean not null default false,
  assessment_invoice  text not null default 'pending' check (assessment_invoice in ('pending', 'invoiced', 'complete')),
  action_note         text check (length(action_note) <= 40),
  created_by          uuid default auth.uid() references auth.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index on public.cases (patient_id);
create unique index cases_one_active_per_discipline on public.cases (patient_id, discipline) where active;
create trigger audit after insert or update or delete on public.cases for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.cases for each row execute function public.set_updated_at();
alter table public.cases enable row level security;
create policy staff_read   on public.cases for select to authenticated using (public.is_staff());
create policy staff_insert on public.cases for insert to authenticated with check (public.is_staff());
create policy staff_update on public.cases for update to authenticated using (public.is_staff()) with check (public.is_staff());
grant select, insert, update on public.cases to authenticated;   -- no delete: set inactive

-- The checklist's steps, in order (used for % complete)
create or replace function public.case_steps_done(c public.cases)
returns int language sql immutable
as $$
  select (c.consent_on is not null)::int + (c.sos_on is not null)::int + (c.fa_on is not null)::int + (c.amtp_draft_on is not null)::int
       + (c.ma_app_on is not null)::int + (c.amtp_final_on is not null)::int + (c.pmb_submitted_on is not null)::int + (c.auth_received_on is not null)::int
$$;

-- Create (p_id null) or update a case. p jsonb carries the case's fields; p_auth (or null) the PMB authorisation:
--   {funder_id, reference, valid_from, valid_to, sessions_authorised, sessions_used_before}.
-- With p_auth, the case's own allocated/previous counts aren't used (the authorisation's are).
create or replace function public.save_case(p_id uuid, p_patient_id uuid, p jsonb, p_auth jsonb default null)
returns uuid language plpgsql security invoker set search_path = public
as $$
declare
  v_case public.cases;
  v_auth uuid;
  v_discipline text := p ->> 'discipline';
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if v_discipline is null then
    raise exception 'Choose the discipline';
  end if;
  if nullif(p ->> 'therapist_id', '') is not null
     and not exists (select 1 from public.staff where user_id = (p ->> 'therapist_id')::uuid and role = 'clinician') then
    raise exception 'The therapist must be a clinician on the staff list';
  end if;

  if p_id is not null then
    select * into v_case from public.cases where id = p_id and patient_id = p_patient_id for update;
    if not found then
      raise exception 'Case not found';
    end if;
    v_auth := v_case.authorisation_id;
  end if;

  -- The PMB authorisation, created or updated in the same step
  if p_auth is not null and jsonb_typeof(p_auth) = 'object' then
    if nullif(p_auth ->> 'funder_id', '') is null then
      raise exception 'Choose the medical aid or funder for the authorisation';
    end if;
    if v_auth is null then
      insert into public.authorisations (patient_id, funder_id, reference, discipline, sessions_authorised, sessions_used_before, valid_from, valid_to)
      values (p_patient_id, (p_auth ->> 'funder_id')::uuid, nullif(btrim(p_auth ->> 'reference'), ''), v_discipline,
              (p_auth ->> 'sessions_authorised')::int, coalesce((p_auth ->> 'sessions_used_before')::int, 0),
              (p_auth ->> 'valid_from')::date, (p_auth ->> 'valid_to')::date)
      returning id into v_auth;
    else
      update public.authorisations
      set funder_id = (p_auth ->> 'funder_id')::uuid, reference = nullif(btrim(p_auth ->> 'reference'), ''), discipline = v_discipline,
          sessions_authorised = (p_auth ->> 'sessions_authorised')::int, sessions_used_before = coalesce((p_auth ->> 'sessions_used_before')::int, 0),
          valid_from = (p_auth ->> 'valid_from')::date, valid_to = (p_auth ->> 'valid_to')::date
      where id = v_auth;
    end if;
  end if;

  if p_id is null then
    insert into public.cases (patient_id, discipline, therapist_id, start_date, active, session_minutes, sessions_per_week, diagnosis, icd10_codes,
                              authorisation_id, sessions_allocated, sessions_previous, consent_on, sos_on, fa_on, amtp_draft_on, ma_app_on,
                              amtp_final_on, pmb_submitted_on, auth_received_on, commission, assessment_invoice, action_note)
    values (p_patient_id, v_discipline, nullif(p ->> 'therapist_id', '')::uuid, coalesce(nullif(p ->> 'start_date', '')::date, current_date),
            coalesce((p ->> 'active')::boolean, true), nullif(p ->> 'session_minutes', '')::smallint, nullif(p ->> 'sessions_per_week', '')::numeric,
            nullif(btrim(p ->> 'diagnosis'), ''), coalesce(array(select jsonb_array_elements_text(p -> 'icd10_codes')), '{}'),
            v_auth, nullif(p ->> 'sessions_allocated', '')::int, coalesce(nullif(p ->> 'sessions_previous', '')::int, 0),
            nullif(p ->> 'consent_on', '')::date, nullif(p ->> 'sos_on', '')::date, nullif(p ->> 'fa_on', '')::date,
            nullif(p ->> 'amtp_draft_on', '')::date, nullif(p ->> 'ma_app_on', '')::date, nullif(p ->> 'amtp_final_on', '')::date,
            nullif(p ->> 'pmb_submitted_on', '')::date, nullif(p ->> 'auth_received_on', '')::date,
            coalesce((p ->> 'commission')::boolean, false), coalesce(nullif(p ->> 'assessment_invoice', ''), 'pending'),
            nullif(btrim(p ->> 'action_note'), ''))
    returning * into v_case;
  else
    update public.cases
    set discipline = v_discipline, therapist_id = nullif(p ->> 'therapist_id', '')::uuid,
        start_date = coalesce(nullif(p ->> 'start_date', '')::date, start_date), active = coalesce((p ->> 'active')::boolean, active),
        session_minutes = nullif(p ->> 'session_minutes', '')::smallint, sessions_per_week = nullif(p ->> 'sessions_per_week', '')::numeric,
        diagnosis = nullif(btrim(p ->> 'diagnosis'), ''), icd10_codes = coalesce(array(select jsonb_array_elements_text(p -> 'icd10_codes')), '{}'),
        authorisation_id = v_auth, sessions_allocated = nullif(p ->> 'sessions_allocated', '')::int,
        sessions_previous = coalesce(nullif(p ->> 'sessions_previous', '')::int, 0),
        consent_on = nullif(p ->> 'consent_on', '')::date, sos_on = nullif(p ->> 'sos_on', '')::date, fa_on = nullif(p ->> 'fa_on', '')::date,
        amtp_draft_on = nullif(p ->> 'amtp_draft_on', '')::date, ma_app_on = nullif(p ->> 'ma_app_on', '')::date,
        amtp_final_on = nullif(p ->> 'amtp_final_on', '')::date, pmb_submitted_on = nullif(p ->> 'pmb_submitted_on', '')::date,
        auth_received_on = nullif(p ->> 'auth_received_on', '')::date,
        commission = coalesce((p ->> 'commission')::boolean, false), assessment_invoice = coalesce(nullif(p ->> 'assessment_invoice', ''), 'pending'),
        action_note = nullif(btrim(p ->> 'action_note'), '')
    where id = p_id
    returning * into v_case;
  end if;
  return v_case.id;
exception
  when unique_violation then
    raise exception 'This patient already has an active % case. Open that one, or set it inactive first.', replace(v_discipline, '_', ' ');
end;
$$;

-- Every case (of one patient, or all) with what the master list shows. Staff only.
create or replace function public.case_overview(p_patient_id uuid default null)
returns table (
  id uuid, patient_id uuid, file_no text, first_name text, last_name text, sex text, date_of_birth date, id_number text,
  address text, town text, phone text, email text, payment_type text, cash_rate_cents bigint, patient_archived boolean,
  referrer_name text, scheme_name text, plan text, member_no text, dependant_code text,
  discipline text, therapist_id uuid, therapist_name text, start_date date, active boolean, session_minutes smallint, sessions_per_week numeric,
  diagnosis text, icd10_codes text[],
  authorisation_id uuid, funder_id uuid, funder_name text, auth_reference text, auth_from date, auth_to date, auth_status text,
  sessions_allocated int, sessions_previous int, sessions_current int, sessions_total int, sessions_balance int,
  consent_on date, sos_on date, fa_on date, amtp_draft_on date, ma_app_on date, amtp_final_on date, pmb_submitted_on date, auth_received_on date,
  steps_done int, pct_complete int, commission boolean, assessment_invoice text, action_note text, updated_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select c.id, p.id, p.file_no, p.first_name, p.last_name, p.sex, p.date_of_birth, p.id_number,
         p.address, p.town, p.phone, p.email, p.payment_type, p.cash_rate_cents, p.archived,
         r.name, m.scheme_name, m.plan, m.member_no, m.dependant_code,
         c.discipline, c.therapist_id, st.display_name, c.start_date, c.active, c.session_minutes, c.sessions_per_week,
         c.diagnosis, c.icd10_codes,
         c.authorisation_id, a.funder_id, f.name, a.reference, a.valid_from, a.valid_to,
         case when a.id is null then null
              when a.cancelled_at is not null then 'cancelled'
              when a.valid_from > current_date then 'not_started'
              when a.valid_to < current_date then 'expired'
              when s.total >= a.sessions_authorised then 'used_up'
              when a.sessions_authorised - s.total <= 2 then 'running_low'
              when a.valid_to <= current_date + 7 then 'expiring'
              else 'active' end,
         s.allocated, s.previous, s.current, s.total, s.allocated - s.total,
         c.consent_on, c.sos_on, c.fa_on, c.amtp_draft_on, c.ma_app_on, c.amtp_final_on, c.pmb_submitted_on, c.auth_received_on,
         public.case_steps_done(c), (public.case_steps_done(c) * 100 / 8),
         c.commission, c.assessment_invoice, c.action_note, c.updated_at
  from public.cases c
  join public.patients p on p.id = c.patient_id
  left join public.referrers r on r.id = p.referrer_id
  left join public.staff st on st.user_id = c.therapist_id
  left join public.authorisations a on a.id = c.authorisation_id
  left join public.funders f on f.id = a.funder_id
  left join lateral (
    select sc.name as scheme_name, mm.plan, mm.member_no, mm.dependant_code
    from public.medical_aid_memberships mm join public.schemes sc on sc.id = mm.scheme_id
    where mm.patient_id = p.id and (mm.valid_to is null or mm.valid_to >= current_date)
    order by mm.valid_from desc nulls last limit 1
  ) m on true
  cross join lateral (
    -- visits recorded here by a clinician of the case's discipline: within the authorisation's dates if there is one,
    -- otherwise from the case's start date
    select coalesce(a.sessions_authorised, c.sessions_allocated, 0) as allocated,
           coalesce(a.sessions_used_before, c.sessions_previous) as previous,
           v.n as current,
           coalesce(a.sessions_used_before, c.sessions_previous) + v.n as total
    from (select count(e.id)::int as n
          from public.encounters e join public.staff s2 on s2.user_id = e.clinician_id
          where e.patient_id = c.patient_id
            and public.discipline_covers(c.discipline, s2.discipline)
            and (e.seen_at at time zone 'Africa/Johannesburg')::date >= coalesce(a.valid_from, c.start_date)
            and (a.valid_to is null or (e.seen_at at time zone 'Africa/Johannesburg')::date <= a.valid_to)) v
  ) s
  where public.is_staff() and (p_patient_id is null or c.patient_id = p_patient_id)
  order by p.last_name, p.first_name, c.active desc, c.start_date desc;
$$;

revoke execute on function public.save_case(uuid, uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.case_overview(uuid) from public, anon;
grant execute on function public.save_case(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.case_overview(uuid) to authenticated;
grant execute on function public.case_steps_done(public.cases) to authenticated;
