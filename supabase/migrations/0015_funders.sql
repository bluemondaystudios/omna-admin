-- Omnacare Administrative, phase 3: funders, authorisations and funder progress reports
--   * funders: medical aids, case managers, insurers and others who authorise and pay for therapy. Any staff member
--     adds or edits them; never deleted (active = false).
--   * authorisations: what a funder authorised for a patient: reference, discipline, number of sessions, dates,
--     the case manager to report to, and sessions already used before this system. Administrative (reception handles
--     them, like medical aid details). Never deleted: cancelled with a reason.
--   * authorisation_usage(): sessions used, counted from visits by a clinician of the authorised discipline within
--     the authorised dates, with a status: active, running low, used up, expiring, expired, not started, cancelled.
--   * funder_reports: a progress report across disciplines for a funder or case manager. Clinical: no table grants.
--     Written once with a frozen snapshot (authorisations and usage, each discipline's plans, goals and scores, and the
--     clinicians' text), never changed or deleted. Writing and sending are logged.

create table public.funders (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (btrim(name) <> '' and length(name) <= 120),      -- 'Discovery Health case management'
  kind           text not null default 'medical_aid' check (kind in ('medical_aid', 'case_manager', 'insurer', 'hospital', 'employer', 'other')),
  contact_person text check (length(contact_person) <= 120),
  phone          text check (length(phone) <= 30),
  email          text check (length(email) <= 200),
  notes          text check (length(notes) <= 1000),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index funders_name_key on public.funders (lower(btrim(name)));
create trigger audit after insert or update or delete on public.funders for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.funders for each row execute function public.set_updated_at();
alter table public.funders enable row level security;
create policy staff_read   on public.funders for select to authenticated using (public.is_staff());
create policy staff_insert on public.funders for insert to authenticated with check (public.is_staff());
create policy staff_update on public.funders for update to authenticated using (public.is_staff()) with check (public.is_staff());
grant select, insert, update on public.funders to authenticated;

create table public.authorisations (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients (id),
  funder_id             uuid not null references public.funders (id),
  reference             text check (length(reference) <= 60),               -- the funder's authorisation number
  discipline            text not null check (discipline in ('physiotherapy', 'occupational_therapy', 'speech_therapy', 'audiology', 'speech_audiology',
                                                            'medicine', 'dietetics', 'psychology', 'nursing', 'other')),
  sessions_authorised   int not null check (sessions_authorised between 1 and 500),
  sessions_used_before  int not null default 0 check (sessions_used_before >= 0),   -- used before Omnacare Administrative was in use
  valid_from            date not null,
  valid_to              date not null,
  case_manager_name     text check (length(case_manager_name) <= 120),
  case_manager_email    text check (length(case_manager_email) <= 200),
  case_manager_phone    text check (length(case_manager_phone) <= 30),
  notes                 text check (length(notes) <= 1000),
  cancelled_at          timestamptz,
  cancel_reason         text,
  created_by            uuid default auth.uid() references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint auth_dates check (valid_to >= valid_from),
  constraint cancel_needs_reason check (cancelled_at is null or btrim(coalesce(cancel_reason, '')) <> '')
);
create index on public.authorisations (patient_id, valid_to desc);
create trigger audit after insert or update or delete on public.authorisations for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.authorisations for each row execute function public.set_updated_at();
alter table public.authorisations enable row level security;
create policy staff_read   on public.authorisations for select to authenticated using (public.is_staff());
create policy staff_insert on public.authorisations for insert to authenticated with check (public.is_staff());
create policy staff_update on public.authorisations for update to authenticated using (public.is_staff()) with check (public.is_staff());
grant select, insert, update on public.authorisations to authenticated;   -- no delete: cancel with a reason

-- Does a visit by a clinician of discipline staff_d count against an authorisation for auth_d?
create or replace function public.discipline_covers(auth_d text, staff_d text)
returns boolean language sql immutable
as $$
  select auth_d = staff_d
      or (staff_d = 'speech_audiology' and auth_d in ('speech_therapy', 'audiology'))
      or (auth_d = 'speech_audiology' and staff_d in ('speech_therapy', 'audiology'))
$$;

-- Every authorisation (of one patient, or all) with sessions used and a status. Staff only.
create or replace function public.authorisation_usage(p_patient_id uuid default null)
returns table (id uuid, patient_id uuid, patient_name text, file_no text, funder_id uuid, funder_name text, reference text, discipline text,
               sessions_authorised int, sessions_used int, sessions_left int, valid_from date, valid_to date,
               case_manager_name text, case_manager_email text, case_manager_phone text, notes text,
               cancelled_at timestamptz, cancel_reason text, status text)
language sql stable security definer set search_path = public
as $$
  select a.id, a.patient_id, p.first_name || ' ' || p.last_name, p.file_no, a.funder_id, f.name, a.reference, a.discipline,
         a.sessions_authorised, u.used, a.sessions_authorised - u.used, a.valid_from, a.valid_to,
         a.case_manager_name, a.case_manager_email, a.case_manager_phone, a.notes, a.cancelled_at, a.cancel_reason,
         case
           when a.cancelled_at is not null then 'cancelled'
           when a.valid_from > current_date then 'not_started'
           when a.valid_to < current_date then 'expired'
           when u.used >= a.sessions_authorised then 'used_up'
           when a.sessions_authorised - u.used <= 2 then 'running_low'
           when a.valid_to <= current_date + 7 then 'expiring'
           else 'active'
         end
  from public.authorisations a
  join public.patients p on p.id = a.patient_id
  join public.funders f on f.id = a.funder_id
  cross join lateral (
    select a.sessions_used_before + count(e.id)::int as used
    from public.encounters e join public.staff s on s.user_id = e.clinician_id
    where e.patient_id = a.patient_id
      and (e.seen_at at time zone 'Africa/Johannesburg')::date between a.valid_from and a.valid_to
      and public.discipline_covers(a.discipline, s.discipline)
  ) u
  where public.is_staff() and (p_patient_id is null or a.patient_id = p_patient_id)
  order by a.valid_to desc, a.created_at desc;
$$;
revoke execute on function public.authorisation_usage(uuid) from public, anon;
grant execute on function public.authorisation_usage(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Funder progress reports (clinical)
-- ---------------------------------------------------------------------------

create table public.funder_reports (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id),
  funder_id    uuid not null references public.funders (id),
  period_from  date not null,
  period_to    date not null,
  snapshot     jsonb not null,
  author       uuid not null default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  constraint report_period check (period_to >= period_from)
);
create index on public.funder_reports (patient_id, created_at desc);

create or replace function public.guard_funder_report()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Funder reports are kept. Write a new report to correct one.';
  end if;
  if (to_jsonb(new) - 'last_sent_at') <> (to_jsonb(old) - 'last_sent_at') then
    raise exception 'A funder report cannot be changed once written. Write a new report to correct it.';
  end if;
  return new;
end;
$$;
create trigger guard_funder_report before update or delete on public.funder_reports
  for each row execute function public.guard_funder_report();
create trigger audit after insert or update or delete on public.funder_reports for each row execute function public.write_audit_log('clinical');
alter table public.funder_reports enable row level security;   -- no policies and no grants: functions only

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme',
                    'create_report', 'send_report', 'view_actions', 'create_funder_report', 'send_funder_report'));

-- p_text: {summary, recommendations, disciplines: {"physiotherapy": {"progress": "...", "request_sessions": 6}, …}}
create or replace function public.create_funder_report(
  p_patient_id uuid, p_funder_id uuid, p_period_from date, p_period_to date, p_text jsonb)
returns public.funder_reports
language plpgsql security definer set search_path = public
as $$
declare
  v_r    public.funder_reports;
  v_snap jsonb;
  v_text jsonb := coalesce(p_text, '{}'::jsonb);
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if not exists (select 1 from public.funders where id = p_funder_id) then
    raise exception 'Funder not found';
  end if;
  if p_period_from is null or p_period_to is null or p_period_to < p_period_from then
    raise exception 'Choose the period the report covers';
  end if;
  if p_period_to > current_date then
    raise exception 'A report cannot cover days still to come';
  end if;
  if jsonb_typeof(v_text) <> 'object' then
    raise exception 'Report text must be an object';
  end if;

  v_snap := jsonb_build_object(
    'practice', (select jsonb_build_object('practice_name', practice_name, 'practice_no', practice_no, 'address', address, 'phone', phone, 'email', email)
                 from public.practice_settings where id = 1),
    'author', (select jsonb_build_object('name', display_name, 'hpcsa_no', hpcsa_no, 'discipline', discipline, 'job_title', job_title)
               from public.staff where user_id = auth.uid()),
    'patient', (select jsonb_build_object('first_name', first_name, 'last_name', last_name, 'file_no', file_no, 'date_of_birth', date_of_birth, 'id_number', id_number)
                from public.patients where id = p_patient_id),
    'membership', (select jsonb_build_object('scheme', s.name, 'plan', m.plan, 'member_no', m.member_no, 'dependant_code', m.dependant_code)
                   from public.medical_aid_memberships m join public.schemes s on s.id = m.scheme_id
                   where m.patient_id = p_patient_id and (m.valid_to is null or m.valid_to >= p_period_to)
                   order by m.valid_from desc nulls last limit 1),
    'funder', (select jsonb_build_object('name', name, 'kind', kind, 'contact_person', contact_person, 'phone', phone, 'email', email)
               from public.funders where id = p_funder_id),
    'authorisations', coalesce((
      select jsonb_agg(jsonb_build_object('reference', u.reference, 'discipline', u.discipline, 'sessions_authorised', u.sessions_authorised,
                                          'sessions_used', u.sessions_used, 'valid_from', u.valid_from, 'valid_to', u.valid_to,
                                          'case_manager_name', u.case_manager_name, 'case_manager_email', u.case_manager_email)
                       order by u.discipline, u.valid_from)
      from public.authorisation_usage(p_patient_id) u
      where u.funder_id = p_funder_id and u.status <> 'cancelled' and u.valid_from <= p_period_to and u.valid_to >= p_period_from
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
               'discipline', tp.discipline, 'condition', tp.condition, 'icd10_codes', to_jsonb(tp.icd10_codes), 'goals', tp.goals,
               'status', tp.status, 'started_on', tp.started_on, 'ended_on', tp.ended_on, 'outcome_summary', tp.outcome_summary,
               'author_name', (select display_name from public.staff where user_id = tp.created_by),
               'sessions_in_period', (select count(*) from public.encounters e where e.patient_id = p_patient_id
                                        and (e.seen_at at time zone 'Africa/Johannesburg')::date between greatest(tp.started_on, p_period_from) and least(coalesce(tp.ended_on, p_period_to), p_period_to)
                                        and exists (select 1 from public.staff s where s.user_id = e.clinician_id and public.discipline_covers(coalesce(tp.discipline, s.discipline), s.discipline))),
               'scores', coalesce((
                 select jsonb_agg(sc order by sc ->> 'kind', sc ->> 'label') from (
                   select jsonb_build_object('kind', kind, 'label', label, 'side', side, 'unit', unit,
                     'first_value', (array_agg(value order by measured_on, created_at))[1], 'first_on', (array_agg(measured_on order by measured_on, created_at))[1],
                     'last_value', (array_agg(value order by measured_on desc, created_at desc))[1], 'last_on', (array_agg(measured_on order by measured_on desc, created_at desc))[1],
                     'count', count(*)) sc
                   from public.outcome_measures where plan_id = tp.id and measured_on <= p_period_to
                   group by kind, lower(label), label, side, unit) x), '[]'::jsonb))
             order by tp.discipline nulls last, tp.started_on)
      from public.treatment_plans tp
      where tp.patient_id = p_patient_id and tp.started_on <= p_period_to and (tp.ended_on is null or tp.ended_on >= p_period_from)
    ), '[]'::jsonb),
    'text', jsonb_build_object(
      'summary', nullif(btrim(v_text ->> 'summary'), ''),
      'recommendations', nullif(btrim(v_text ->> 'recommendations'), ''),
      'disciplines', coalesce((
        select jsonb_object_agg(d.key, jsonb_build_object('progress', nullif(btrim(d.value ->> 'progress'), ''),
                                                           'request_sessions', nullif(d.value ->> 'request_sessions', '')::int))
        from jsonb_each(coalesce(v_text -> 'disciplines', '{}'::jsonb)) d
        where nullif(btrim(d.value ->> 'progress'), '') is not null or nullif(d.value ->> 'request_sessions', '') is not null
      ), '{}'::jsonb))
  );

  insert into public.funder_reports (patient_id, funder_id, period_from, period_to, snapshot)
  values (p_patient_id, p_funder_id, p_period_from, p_period_to, v_snap)
  returning * into v_r;
  perform public.log_access(p_patient_id, 'create_funder_report', (v_snap #>> '{funder,name}'));
  return v_r;
end;
$$;

create or replace function public.record_funder_report_sent(p_id uuid)
returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare
  v_r  public.funder_reports;
  v_at timestamptz := now();
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  update public.funder_reports set last_sent_at = v_at where id = p_id returning * into v_r;
  if not found then
    raise exception 'Report not found';
  end if;
  perform public.log_access(v_r.patient_id, 'send_funder_report', v_r.snapshot #>> '{funder,name}');
  return v_at;
end;
$$;

revoke execute on function public.create_funder_report(uuid, uuid, date, date, jsonb) from public, anon;
revoke execute on function public.record_funder_report_sent(uuid) from public, anon;
grant execute on function public.create_funder_report(uuid, uuid, date, date, jsonb) to authenticated;
grant execute on function public.record_funder_report_sent(uuid) to authenticated;

-- The clinical record now includes funder reports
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

-- Backups made by a clinician-admin include funder reports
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
