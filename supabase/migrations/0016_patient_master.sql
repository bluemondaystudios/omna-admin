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
