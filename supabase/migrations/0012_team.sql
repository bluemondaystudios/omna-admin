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
                    'create_report', 'send_report', 'view_actions'));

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
