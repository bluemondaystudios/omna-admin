-- Omnacare Administrative, phase 1 (physio): treatment plans and progress
--   * treatment_plans: per patient, the condition being treated (with ICD-10), goals, planned sessions, and
--     status (active, completed, discharged). Sessions done are counted from visits, never typed in.
--   * outcome_measures: scores per session: pain (0–10 NRS), range of motion (degrees) and functional scores
--     (ODI, NDI, LEFS, PSFS…), charted over time on the clinical record.
--   * Both are clinical: no table grants; read through patient_clinical_record() (logged), written through the
--     functions below (clinicians only). Every change is in the audit log, flagged clinical.

create type public.plan_status as enum ('active', 'completed', 'discharged');

create table public.treatment_plans (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients (id),
  condition        text not null check (btrim(condition) <> ''),
  icd10_codes      text[] not null default '{}',
  goals            text,
  planned_sessions smallint check (planned_sessions between 1 and 200),
  started_on       date not null default current_date,
  status           public.plan_status not null default 'active',
  ended_on         date,
  outcome_summary  text,             -- how it ended: for the discharge or progress report
  created_by       uuid default auth.uid() references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint plan_end_matches_status check ((status = 'active') = (ended_on is null)),
  constraint plan_end_after_start check (ended_on is null or ended_on >= started_on)
);
create index on public.treatment_plans (patient_id, started_on desc);

create type public.measure_kind as enum ('pain', 'rom', 'function');

create table public.outcome_measures (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id),
  plan_id      uuid references public.treatment_plans (id),
  measured_on  date not null default current_date,
  kind         public.measure_kind not null,
  label        text not null check (btrim(label) <> '' and length(label) <= 80),   -- 'Pain', 'Knee flexion', 'ODI'…
  side         text check (side in ('left', 'right')),
  value        numeric(6, 1) not null,
  scale_max    numeric(6, 1) check (scale_max > 0),   -- e.g. 10 for pain, 80 for LEFS, 100 for ODI %
  unit         text check (length(unit) <= 10),       -- '/10', '°', '%', 's', 'm'
  notes        text,
  recorded_by  uuid not null default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  constraint pain_is_0_to_10 check (kind <> 'pain' or (value between 0 and 10 and scale_max = 10)),
  constraint rom_in_degrees check (kind <> 'rom' or (value between -30 and 360 and unit = '°')),
  constraint score_within_scale check (scale_max is null or value between 0 and scale_max),
  constraint function_not_negative check (kind <> 'function' or value >= 0)
);
create index on public.outcome_measures (patient_id, measured_on);

create trigger audit after insert or update or delete on public.treatment_plans for each row execute function public.write_audit_log('clinical');
create trigger audit after insert or update or delete on public.outcome_measures for each row execute function public.write_audit_log('clinical');
create trigger set_updated_at before update on public.treatment_plans for each row execute function public.set_updated_at();

alter table public.treatment_plans  enable row level security;   -- no policies and no grants: functions only
alter table public.outcome_measures enable row level security;

-- The clinical record now includes plans (with sessions done, counted from visits) and scores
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
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Create (p_id null) or edit a plan. Ended plans can't be edited: reopen them first.
create or replace function public.save_plan(
  p_id uuid, p_patient_id uuid, p_condition text, p_icd10_codes text[], p_goals text,
  p_planned_sessions int, p_started_on date)
returns public.treatment_plans
language plpgsql security definer set search_path = public
as $$
declare
  v_plan public.treatment_plans;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if p_condition is null or btrim(p_condition) = '' then
    raise exception 'Say what condition is being treated';
  end if;
  if p_id is null then
    if not exists (select 1 from public.patients where id = p_patient_id) then
      raise exception 'Patient not found';
    end if;
    insert into public.treatment_plans (patient_id, condition, icd10_codes, goals, planned_sessions, started_on)
    values (p_patient_id, btrim(p_condition), coalesce(p_icd10_codes, '{}'), nullif(btrim(p_goals), ''),
            p_planned_sessions, coalesce(p_started_on, current_date))
    returning * into v_plan;
  else
    select * into v_plan from public.treatment_plans where id = p_id for update;
    if not found or v_plan.patient_id <> p_patient_id then
      raise exception 'Treatment plan not found';
    end if;
    if v_plan.status <> 'active' then
      raise exception 'This plan has ended. Reopen it before changing it.';
    end if;
    update public.treatment_plans
    set condition = btrim(p_condition), icd10_codes = coalesce(p_icd10_codes, '{}'), goals = nullif(btrim(p_goals), ''),
        planned_sessions = p_planned_sessions, started_on = coalesce(p_started_on, started_on)
    where id = p_id
    returning * into v_plan;
  end if;
  return v_plan;
end;
$$;

-- Complete, discharge or reopen a plan. Ending one records the date and, optionally, how it went.
create or replace function public.set_plan_status(p_id uuid, p_status public.plan_status, p_outcome_summary text default null, p_ended_on date default null)
returns public.treatment_plans
language plpgsql security definer set search_path = public
as $$
declare
  v_plan public.treatment_plans;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_plan from public.treatment_plans where id = p_id for update;
  if not found then
    raise exception 'Treatment plan not found';
  end if;
  if p_status = 'active' then
    update public.treatment_plans set status = 'active', ended_on = null where id = p_id returning * into v_plan;
  else
    if coalesce(p_ended_on, current_date) < v_plan.started_on then
      raise exception 'A plan cannot end before it started';
    end if;
    update public.treatment_plans
    set status = p_status, ended_on = coalesce(p_ended_on, current_date),
        outcome_summary = coalesce(nullif(btrim(p_outcome_summary), ''), outcome_summary)
    where id = p_id
    returning * into v_plan;
  end if;
  return v_plan;
end;
$$;

-- Record one session's scores in one go. p_measures: [{kind, label, side, value, scale_max, unit, notes}, …]
create or replace function public.add_measures(p_patient_id uuid, p_plan_id uuid, p_measured_on date, p_measures jsonb)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_count int;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if p_plan_id is not null and not exists (select 1 from public.treatment_plans where id = p_plan_id and patient_id = p_patient_id) then
    raise exception 'That treatment plan belongs to a different patient';
  end if;
  if p_measured_on > current_date then
    raise exception 'Scores cannot be dated in the future';
  end if;
  if jsonb_typeof(p_measures) <> 'array' or jsonb_array_length(p_measures) = 0 then
    raise exception 'Enter at least one score';
  end if;

  insert into public.outcome_measures (patient_id, plan_id, measured_on, kind, label, side, value, scale_max, unit, notes)
  select p_patient_id, p_plan_id, coalesce(p_measured_on, current_date),
         (m ->> 'kind')::public.measure_kind, btrim(m ->> 'label'), nullif(m ->> 'side', ''),
         (m ->> 'value')::numeric, (m ->> 'scale_max')::numeric, nullif(m ->> 'unit', ''), nullif(btrim(m ->> 'notes'), '')
  from jsonb_array_elements(p_measures) m;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- A score typed wrongly can be removed by whoever recorded it, on the day it was recorded. The audit log keeps it.
create or replace function public.delete_measure(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_m public.outcome_measures;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_m from public.outcome_measures where id = p_id for update;
  if not found then
    raise exception 'Score not found';
  end if;
  if v_m.recorded_by <> auth.uid() or v_m.created_at < now() - interval '24 hours' then
    raise exception 'Only the person who recorded a score can remove it, within a day. Record a new score instead.';
  end if;
  delete from public.outcome_measures where id = p_id;
end;
$$;

-- Backups made by a clinician-admin include plans and scores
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
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from (
         select patient_id from public.clinical_notes where signed_at is not null
         union select patient_id from public.treatment_plans
         union select patient_id from public.outcome_measures) x)));
  end if;
  return v_result;
end;
$$;

revoke execute on function public.save_plan(uuid, uuid, text, text[], text, int, date) from public, anon;
revoke execute on function public.set_plan_status(uuid, public.plan_status, text, date) from public, anon;
revoke execute on function public.add_measures(uuid, uuid, date, jsonb) from public, anon;
revoke execute on function public.delete_measure(uuid) from public, anon;
grant execute on function public.save_plan(uuid, uuid, text, text[], text, int, date) to authenticated;
grant execute on function public.set_plan_status(uuid, public.plan_status, text, date) to authenticated;
grant execute on function public.add_measures(uuid, uuid, date, jsonb) to authenticated;
grant execute on function public.delete_measure(uuid) to authenticated;
