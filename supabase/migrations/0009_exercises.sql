-- Omnacare Administrative, phase 2 (physio): home exercise programmes
--   * exercises: the practice's exercise library (name, body area, instructions, usual dose, optional picture).
--     Clinicians only. Never deleted: retire one with active = false.
--   * home_programmes + home_programme_items: a patient's programme. Each item copies the exercise's name,
--     instructions and picture when it's added, so editing the library later doesn't change what a patient was given.
--     Clinical: no table grants; read through patient_clinical_record() (logged), written through the functions below.
--   * Sharing a programme with the patient (PDF or WhatsApp) is logged in access_log ('share_programme').
--   * Storage bucket 'exercise-images' (private): {exercise_id}.jpg. Clinicians read, upload and replace; nobody deletes.

create table public.exercises (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (btrim(name) <> '' and length(name) <= 120),
  body_area            text not null default 'general' check (body_area in
                         ('neck', 'shoulder', 'elbow_wrist_hand', 'back', 'hip', 'knee', 'ankle_foot', 'core', 'balance', 'general')),
  instructions         text not null default '' check (length(instructions) <= 2000),
  default_sets         smallint check (default_sets between 1 and 20),
  default_reps         smallint check (default_reps between 1 and 200),
  default_hold_seconds smallint check (default_hold_seconds between 1 and 600),
  default_frequency    text check (length(default_frequency) <= 60),
  image_path           text check (image_path ~ '^[0-9a-f-]{36}\.jpg$'),
  active               boolean not null default true,
  created_by           uuid default auth.uid() references auth.users (id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index exercises_name_key on public.exercises (lower(btrim(name)));

create trigger audit after insert or update or delete on public.exercises for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.exercises for each row execute function public.set_updated_at();

alter table public.exercises enable row level security;
create policy clinician_read   on public.exercises for select to authenticated using (public.is_clinician());
create policy clinician_insert on public.exercises for insert to authenticated with check (public.is_clinician());
create policy clinician_update on public.exercises for update to authenticated using (public.is_clinician()) with check (public.is_clinician());
grant select, insert, update on public.exercises to authenticated;   -- no delete: retire with active = false

create table public.home_programmes (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id),
  plan_id        uuid references public.treatment_plans (id),
  title          text not null check (btrim(title) <> '' and length(title) <= 120),
  notes          text check (length(notes) <= 2000),
  status         text not null default 'active' check (status in ('active', 'stopped')),
  last_shared_at timestamptz,
  created_by     uuid default auth.uid() references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on public.home_programmes (patient_id, created_at desc);

create table public.home_programme_items (
  id           uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.home_programmes (id) on delete cascade,
  position     smallint not null default 0,
  exercise_id  uuid references public.exercises (id),
  name         text not null check (btrim(name) <> '' and length(name) <= 120),
  instructions text not null default '' check (length(instructions) <= 2000),
  image_path   text check (image_path ~ '^[0-9a-f-]{36}\.jpg$'),
  sets         smallint check (sets between 1 and 20),
  reps         smallint check (reps between 1 and 200),
  hold_seconds smallint check (hold_seconds between 1 and 600),
  frequency    text check (length(frequency) <= 60),
  notes        text check (length(notes) <= 500)
);
create index on public.home_programme_items (programme_id, position);

create trigger audit after insert or update or delete on public.home_programmes      for each row execute function public.write_audit_log('clinical');
create trigger audit after insert or update or delete on public.home_programme_items for each row execute function public.write_audit_log('clinical');
create trigger set_updated_at before update on public.home_programmes for each row execute function public.set_updated_at();

alter table public.home_programmes      enable row level security;   -- no policies and no grants: functions only
alter table public.home_programme_items enable row level security;

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme'));

-- The clinical record now also includes the patient's exercise programmes, with their exercises in order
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
      select jsonb_agg(to_jsonb(n) || jsonb_build_object('author_name', s.display_name)
                       order by n.created_at desc)
      from public.clinical_notes n left join public.staff s on s.user_id = n.author
      where n.patient_id = p_patient_id
        and (n.signed_at is not null or n.author = auth.uid())   -- others' unsigned drafts stay private
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(to_jsonb(tp) || jsonb_build_object('sessions_done', (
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
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Create (p_id null) or edit a programme. p_items replaces the exercise list:
-- [{exercise_id, name, instructions, image_path, sets, reps, hold_seconds, frequency, notes}, …] in order.
create or replace function public.save_programme(
  p_id uuid, p_patient_id uuid, p_plan_id uuid, p_title text, p_notes text, p_items jsonb)
returns public.home_programmes
language plpgsql security definer set search_path = public
as $$
declare
  v_prog public.home_programmes;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'Give the programme a title';
  end if;
  if p_plan_id is not null and not exists (select 1 from public.treatment_plans where id = p_plan_id and patient_id = p_patient_id) then
    raise exception 'That treatment plan belongs to a different patient';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one exercise';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'A programme can have at most 30 exercises';
  end if;

  if p_id is null then
    insert into public.home_programmes (patient_id, plan_id, title, notes)
    values (p_patient_id, p_plan_id, btrim(p_title), nullif(btrim(p_notes), ''))
    returning * into v_prog;
  else
    select * into v_prog from public.home_programmes where id = p_id for update;
    if not found or v_prog.patient_id <> p_patient_id then
      raise exception 'Programme not found';
    end if;
    if v_prog.status <> 'active' then
      raise exception 'This programme was stopped. Start a new one instead.';
    end if;
    update public.home_programmes
    set plan_id = p_plan_id, title = btrim(p_title), notes = nullif(btrim(p_notes), '')
    where id = p_id
    returning * into v_prog;
    delete from public.home_programme_items where programme_id = p_id;   -- the change log keeps the old list
  end if;

  insert into public.home_programme_items
    (programme_id, position, exercise_id, name, instructions, image_path, sets, reps, hold_seconds, frequency, notes)
  select v_prog.id, (ord - 1)::smallint, nullif(it ->> 'exercise_id', '')::uuid, btrim(it ->> 'name'),
         coalesce(it ->> 'instructions', ''), nullif(it ->> 'image_path', ''),
         (it ->> 'sets')::smallint, (it ->> 'reps')::smallint, (it ->> 'hold_seconds')::smallint,
         nullif(btrim(it ->> 'frequency'), ''), nullif(btrim(it ->> 'notes'), '')
  from jsonb_array_elements(p_items) with ordinality as x(it, ord);
  return v_prog;
end;
$$;

create or replace function public.set_programme_status(p_id uuid, p_status text)
returns public.home_programmes
language plpgsql security definer set search_path = public
as $$
declare
  v_prog public.home_programmes;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  update public.home_programmes set status = p_status where id = p_id returning * into v_prog;
  if not found then
    raise exception 'Programme not found';
  end if;
  return v_prog;
end;
$$;

-- Call when the programme leaves the app (shared or downloaded): it's logged, and the card shows when it was sent
create or replace function public.record_programme_shared(p_id uuid)
returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare
  v_prog public.home_programmes;
  v_at   timestamptz := now();
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  update public.home_programmes set last_shared_at = v_at where id = p_id returning * into v_prog;
  if not found then
    raise exception 'Programme not found';
  end if;
  perform public.log_access(v_prog.patient_id, 'share_programme', v_prog.title);
  return v_at;
end;
$$;

-- Backups made by a clinician-admin include programmes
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
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from (
         select patient_id from public.clinical_notes where signed_at is not null
         union select patient_id from public.treatment_plans
         union select patient_id from public.outcome_measures
         union select patient_id from public.home_programmes) x)));
  end if;
  return v_result;
end;
$$;

revoke execute on function public.save_programme(uuid, uuid, uuid, text, text, jsonb) from public, anon;
revoke execute on function public.set_programme_status(uuid, text) from public, anon;
revoke execute on function public.record_programme_shared(uuid) from public, anon;
grant execute on function public.save_programme(uuid, uuid, uuid, text, text, jsonb) to authenticated;
grant execute on function public.set_programme_status(uuid, text) to authenticated;
grant execute on function public.record_programme_shared(uuid) to authenticated;

-- Exercise pictures
insert into storage.buckets (id, name, public) values ('exercise-images', 'exercise-images', false);
create policy exercise_images_read   on storage.objects for select to authenticated
  using (bucket_id = 'exercise-images' and public.is_clinician());
create policy exercise_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exercise-images' and public.is_clinician() and name ~ '^[0-9a-f-]{36}\.jpg$');
create policy exercise_images_update on storage.objects for update to authenticated
  using (bucket_id = 'exercise-images' and public.is_clinician());
-- No delete policy: pictures stay, like every other file
