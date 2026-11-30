-- Omnacare Administrative, phase 3 (physio): referrals and report letters
--   * referrers: doctors and other practitioners who refer patients (contact details only, no patient data).
--     Any staff member can add or edit them; never deleted (active = false).
--   * patients.referrer_id (administrative: reception can record it) and treatment_plans.referrer_id
--     (the plan's referrer; save_plan() now takes p_referrer_id).
--   * report_letters: progress and discharge letters. Clinical: no table grants. A letter is created once with a
--     frozen snapshot of everything it prints (practice, physio, patient, referrer, plan, sessions, scores, and the
--     physio's text), so its PDF always looks as it did when written. Corrections are a new letter.
--   * Writing a letter and sending it are logged in access_log ('create_report', 'send_report').

create table public.referrers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> '' and length(name) <= 120),     -- 'Dr A.H. Narotam'
  profession text check (length(profession) <= 60),                              -- 'GP', 'Orthopaedic surgeon'
  practice   text check (length(practice) <= 120),
  practice_no text check (length(practice_no) <= 20),
  phone      text check (length(phone) <= 30),
  email      text check (length(email) <= 200),
  address    text check (length(address) <= 300),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger audit after insert or update or delete on public.referrers for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.referrers for each row execute function public.set_updated_at();
alter table public.referrers enable row level security;
create policy staff_read   on public.referrers for select to authenticated using (public.is_staff());
create policy staff_insert on public.referrers for insert to authenticated with check (public.is_staff());
create policy staff_update on public.referrers for update to authenticated using (public.is_staff()) with check (public.is_staff());
grant select, insert, update on public.referrers to authenticated;   -- no delete: retire with active = false

alter table public.patients add column referrer_id uuid references public.referrers (id);
alter table public.treatment_plans add column referrer_id uuid references public.referrers (id);

-- save_plan() gains the referrer (default: the patient's referrer, on a new plan)
drop function public.save_plan(uuid, uuid, text, text[], text, int, date);
create or replace function public.save_plan(
  p_id uuid, p_patient_id uuid, p_condition text, p_icd10_codes text[], p_goals text,
  p_planned_sessions int, p_started_on date, p_referrer_id uuid default null)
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
    insert into public.treatment_plans (patient_id, condition, icd10_codes, goals, planned_sessions, started_on, referrer_id)
    values (p_patient_id, btrim(p_condition), coalesce(p_icd10_codes, '{}'), nullif(btrim(p_goals), ''),
            p_planned_sessions, coalesce(p_started_on, current_date),
            coalesce(p_referrer_id, (select referrer_id from public.patients where id = p_patient_id)))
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
        planned_sessions = p_planned_sessions, started_on = coalesce(p_started_on, started_on), referrer_id = p_referrer_id
    where id = p_id
    returning * into v_plan;
  end if;
  return v_plan;
end;
$$;
revoke execute on function public.save_plan(uuid, uuid, text, text[], text, int, date, uuid) from public, anon;
grant execute on function public.save_plan(uuid, uuid, text, text[], text, int, date, uuid) to authenticated;

create table public.report_letters (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients (id),
  plan_id     uuid references public.treatment_plans (id),
  referrer_id uuid references public.referrers (id),
  kind        text not null check (kind in ('progress', 'discharge')),
  letter_date date not null default current_date,
  snapshot    jsonb not null,         -- everything the letter prints, frozen when written
  author      uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  last_sent_at timestamptz
);
create index on public.report_letters (patient_id, created_at desc);

-- Letters are permanent: only last_sent_at may change
create or replace function public.guard_report_letter()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Letters are kept. Write a new letter to correct one.';
  end if;
  if (to_jsonb(new) - 'last_sent_at') <> (to_jsonb(old) - 'last_sent_at') then
    raise exception 'A letter cannot be changed once written. Write a new letter to correct it.';
  end if;
  return new;
end;
$$;
create trigger guard_report_letter before update or delete on public.report_letters
  for each row execute function public.guard_report_letter();
create trigger audit after insert or update or delete on public.report_letters for each row execute function public.write_audit_log('clinical');
alter table public.report_letters enable row level security;   -- no policies and no grants: functions only

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme',
                    'create_report', 'send_report'));

-- Write a letter. p_text: {to_note, findings, treatment, progress, recommendations} (all optional strings);
-- p_include_scores: print the plan's outcome scores (first and latest of each).
create or replace function public.create_report_letter(
  p_patient_id uuid, p_plan_id uuid, p_kind text, p_referrer_id uuid, p_letter_date date, p_text jsonb, p_include_scores boolean default true)
returns public.report_letters
language plpgsql security definer set search_path = public
as $$
declare
  v_plan    public.treatment_plans;
  v_letter  public.report_letters;
  v_snap    jsonb;
  v_scores  jsonb := '[]'::jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if p_kind not in ('progress', 'discharge') then
    raise exception 'A letter is a progress report or a discharge report';
  end if;
  if coalesce(p_letter_date, current_date) > current_date then
    raise exception 'A letter cannot be dated in the future';
  end if;
  if p_plan_id is not null then
    select * into v_plan from public.treatment_plans where id = p_plan_id and patient_id = p_patient_id;
    if not found then
      raise exception 'That treatment plan belongs to a different patient';
    end if;
  end if;
  if p_referrer_id is not null and not exists (select 1 from public.referrers where id = p_referrer_id) then
    raise exception 'Referrer not found';
  end if;
  if not exists (select 1 from jsonb_each_text(coalesce(p_text, '{}'::jsonb)) t where btrim(t.value) <> '')
     and p_plan_id is null then
    raise exception 'Write something in the letter, or link it to a treatment plan';
  end if;

  -- First and latest score of each measure on this plan
  if p_plan_id is not null and coalesce(p_include_scores, true) then
    select coalesce(jsonb_agg(s order by s ->> 'kind', s ->> 'label', s ->> 'side'), '[]'::jsonb) into v_scores
    from (
      select jsonb_build_object(
        'kind', kind, 'label', label, 'side', side, 'unit', unit,
        'first_value', (array_agg(value order by measured_on, created_at))[1],
        'first_on',    (array_agg(measured_on order by measured_on, created_at))[1],
        'last_value',  (array_agg(value order by measured_on desc, created_at desc))[1],
        'last_on',     (array_agg(measured_on order by measured_on desc, created_at desc))[1],
        'count', count(*)) s
      from public.outcome_measures
      where plan_id = p_plan_id
      group by kind, lower(label), label, side, unit
    ) x;
  end if;

  v_snap := jsonb_build_object(
    'practice', (select jsonb_build_object('practice_name', practice_name, 'practice_no', practice_no, 'address', address,
                                           'phone', phone, 'email', email) from public.practice_settings where id = 1),
    'author', (select jsonb_build_object('name', display_name, 'hpcsa_no', hpcsa_no) from public.staff where user_id = auth.uid()),
    'patient', (select jsonb_build_object('first_name', first_name, 'last_name', last_name, 'file_no', file_no,
                                          'date_of_birth', date_of_birth, 'id_number', id_number)
                from public.patients where id = p_patient_id),
    'referrer', (select to_jsonb(r) - 'created_at' - 'updated_at' - 'active' from public.referrers r where r.id = p_referrer_id),
    'plan', case when p_plan_id is null then null else
      jsonb_build_object('condition', v_plan.condition, 'icd10_codes', to_jsonb(v_plan.icd10_codes), 'goals', v_plan.goals,
        'planned_sessions', v_plan.planned_sessions, 'started_on', v_plan.started_on, 'status', v_plan.status,
        'ended_on', v_plan.ended_on, 'outcome_summary', v_plan.outcome_summary,
        'sessions_done', (select count(*) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)),
        'first_visit', (select min((e.seen_at at time zone 'Africa/Johannesburg')::date) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)),
        'last_visit', (select max((e.seen_at at time zone 'Africa/Johannesburg')::date) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)))
    end,
    'scores', v_scores,
    'text', (select coalesce(jsonb_object_agg(key, btrim(value)), '{}'::jsonb) from jsonb_each_text(coalesce(p_text, '{}'::jsonb))
             where key in ('to_note', 'findings', 'treatment', 'progress', 'recommendations') and btrim(value) <> '')
  );

  insert into public.report_letters (patient_id, plan_id, referrer_id, kind, letter_date, snapshot)
  values (p_patient_id, p_plan_id, p_referrer_id, p_kind, coalesce(p_letter_date, current_date), v_snap)
  returning * into v_letter;
  perform public.log_access(p_patient_id, 'create_report', p_kind || ' report');
  return v_letter;
end;
$$;

create or replace function public.record_letter_sent(p_id uuid)
returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare
  v_letter public.report_letters;
  v_at     timestamptz := now();
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  update public.report_letters set last_sent_at = v_at where id = p_id returning * into v_letter;
  if not found then
    raise exception 'Letter not found';
  end if;
  perform public.log_access(v_letter.patient_id, 'send_report', v_letter.kind || ' report');
  return v_at;
end;
$$;

revoke execute on function public.create_report_letter(uuid, uuid, text, uuid, date, jsonb, boolean) from public, anon;
revoke execute on function public.record_letter_sent(uuid) from public, anon;
grant execute on function public.create_report_letter(uuid, uuid, text, uuid, date, jsonb, boolean) to authenticated;
grant execute on function public.record_letter_sent(uuid) to authenticated;

-- The clinical record now also includes the patient's letters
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
    ), '[]'::jsonb),
    'letters', coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at desc)
      from public.report_letters rl where rl.patient_id = p_patient_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Backups made by a clinician-admin include letters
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
         union select patient_id from public.report_letters) x)));
  end if;
  return v_result;
end;
$$;
