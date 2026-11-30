-- Omnacare Administrative: initial schema (Supabase / PostgreSQL 16)
--
-- Patient records, clinical notes, documents, billing, medical aid claims, expenses and appointments
-- for Omnacare Multidisciplinary Practice.
--
-- Ground rules enforced here, not only in the app:
--   * Only active staff, signed in WITH a second factor (MFA, aal2), see or change anything.
--   * Clinical information (notes, clinical summary, clinical documents) is for clinicians only,
--     is read through functions that log every access, and signed notes can never be changed.
--   * Patient file numbers and invoice numbers are gap-free; issued invoices are frozen.
--   * Nothing that is a record is ever hard-deleted.
--   * Money is integer cents (bigint). Never floats.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Staff and access helpers
-- ---------------------------------------------------------------------------

-- clinician: doctor or nurse; may read and write clinical information
-- reception: patients, medical aid, appointments, billing; no clinical information
create type public.staff_role as enum ('clinician', 'reception');

create table public.staff (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  role         public.staff_role not null,
  is_admin     boolean not null default false,  -- manages settings and staff, reads the logs
  hpcsa_no     text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

-- Nobody can change their own role or admin rights (so an admin can't make themselves a clinician).
-- The first accounts are added in the SQL editor, where there is no signed-in user.
create or replace function public.guard_staff()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(new.user_id, old.user_id) = auth.uid() then
    if tg_op <> 'UPDATE' or new.role <> old.role or new.is_admin <> old.is_admin or new.active <> old.active then
      raise exception 'You can''t change your own access. Ask another admin.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_staff before insert or update or delete on public.staff
  for each row execute function public.guard_staff();

-- True when this session passed the second sign-in step (authenticator app)
create or replace function public.mfa_ok()
returns boolean language sql stable
as $$ select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' $$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.mfa_ok() and exists (select 1 from public.staff where user_id = auth.uid() and active);
$$;

create or replace function public.is_clinician()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.mfa_ok() and exists (select 1 from public.staff where user_id = auth.uid() and active and role = 'clinician');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.mfa_ok() and exists (select 1 from public.staff where user_id = auth.uid() and active and is_admin);
$$;

-- What the app asks right after the password step, before MFA: "who am I here?"
-- Returns no row for someone who isn't staff. Reveals nothing about anyone else.
create or replace function public.whoami()
returns table (display_name text, role public.staff_role, is_admin boolean, mfa_ok boolean)
language sql stable security definer set search_path = public
as $$
  select s.display_name, s.role, s.is_admin, public.mfa_ok()
  from public.staff s where s.user_id = auth.uid() and s.active;
$$;

-- ---------------------------------------------------------------------------
-- Practice settings (single row) and counters (hidden)
-- ---------------------------------------------------------------------------

create table public.practice_settings (
  id                         smallint primary key default 1 check (id = 1),
  practice_name              text not null default 'Omnacare Multidisciplinary Practice',
  legal_name                 text,
  practice_no                text,  -- BHF / PCNS practice number ("Pr" on the website), needed on medical aid accounts
  registration_no            text,
  address                    text not null default 'K90 Centre, Suite N5B, Cnr North Rand & Rondebult Rd, Jansen Park, Boksburg, 1459',
  phone                      text not null default '076 034 4131',
  alt_phone                  text default null,
  email                      text not null default 'info@omnacare.co.za',
  bank_name                  text,
  account_name               text,
  account_no                 text,
  branch_code                text,
  account_type               text,
  -- VAT: off by default. When on, invoices issued from then on are TAX INVOICES with VAT added.
  vat_registered             boolean not null default false,
  vat_no                     text,
  vat_rate_bp                int not null default 1500 check (vat_rate_bp between 0 and 10000),  -- basis points: 1500 = 15%
  file_prefix                text not null default 'OC-',
  invoice_prefix             text not null default 'INV-',
  payment_terms_days         int  not null default 30 check (payment_terms_days >= 0),
  invoice_footer             text default 'Bringing rehabilitation home',
  financial_year_start_month smallint not null default 3 check (financial_year_start_month between 1 and 12),
  idle_sign_out_minutes      int not null default 15 check (idle_sign_out_minutes between 5 and 240),
  last_backup_at             timestamptz,
  updated_at                 timestamptz not null default now(),
  constraint vat_needs_number check (not vat_registered or nullif(btrim(vat_no), '') is not null)
);
insert into public.practice_settings default values;

-- Gap-free numbers: counter rows, not sequences (sequences skip on rollback)
create table public.counters (
  name       text primary key check (name in ('patient_file', 'invoice')),
  last_value int not null default 0
);
insert into public.counters (name) values ('patient_file'), ('invoice');

create or replace function public.next_counter(p_name text)
returns int language sql security definer set search_path = public
as $$ update public.counters set last_value = last_value + 1 where name = p_name returning last_value $$;
revoke execute on function public.next_counter(text) from public, anon, authenticated;

create or replace function public.pad_number(p_prefix text, p_value int, p_width int)
returns text language sql immutable
as $$ select p_prefix || lpad(p_value::text, greatest(p_width, length(p_value::text)), '0') $$;

-- ---------------------------------------------------------------------------
-- Medical aid schemes
-- ---------------------------------------------------------------------------

create table public.schemes (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.schemes (name) values
  ('Discovery Health'), ('Bonitas'), ('Bestmed'), ('Sizwe Hosmed'), ('Affinity Health'), ('Kaelo');

-- ---------------------------------------------------------------------------
-- Patients
-- ---------------------------------------------------------------------------

create table public.patients (
  id                       uuid primary key default gen_random_uuid(),
  file_no                  text unique,                -- set by the database: OC-00001, OC-00002, ...
  first_name               text not null,
  last_name                text not null,
  preferred_name           text,
  id_number                text,                       -- SA ID number
  passport_no              text,
  date_of_birth            date,
  sex                      text check (sex in ('female', 'male', 'other')),
  phone                    text,
  alt_phone                text,
  email                    text,
  address                  text,
  language                 text,
  next_of_kin_name         text,
  next_of_kin_phone        text,
  next_of_kin_relationship text,
  admin_notes              text,                       -- non-clinical only (e.g. "prefers WhatsApp")
  archived                 boolean not null default false,
  created_by               uuid default auth.uid() references auth.users (id),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create unique index patients_id_number_key on public.patients (id_number) where id_number is not null and btrim(id_number) <> '';
create index on public.patients (lower(last_name), lower(first_name));
create index on public.patients (phone);

create or replace function public.patients_file_no()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.file_no := public.pad_number((select file_prefix from public.practice_settings where id = 1),
                                     public.next_counter('patient_file'), 5);
  elsif new.file_no is distinct from old.file_no then
    raise exception 'A patient''s file number cannot be changed';
  end if;
  return new;
end;
$$;
create trigger patients_file_no before insert or update on public.patients
  for each row execute function public.patients_file_no();

-- Clinical summary: separate table so reception can't read it (RLS works on rows, not columns)
create table public.patient_clinical (
  patient_id         uuid primary key references public.patients (id),
  allergies          text,
  chronic_conditions text,
  current_medication text,
  updated_by         uuid default auth.uid() references auth.users (id),
  updated_at         timestamptz not null default now()
);

create table public.medical_aid_memberships (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients (id),
  scheme_id             uuid not null references public.schemes (id),
  plan                  text,
  member_no             text not null,
  dependant_code        text,
  is_main_member        boolean not null default true,
  main_member_name      text,
  main_member_id_number text,
  main_member_phone     text,
  valid_from            date,
  valid_to              date,     -- null = current. A change of scheme ends this row and adds a new one.
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint main_member_details check (is_main_member or main_member_name is not null),
  constraint valid_range check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create index on public.medical_aid_memberships (patient_id);

-- ---------------------------------------------------------------------------
-- Visits (encounters), clinical notes, documents
-- ---------------------------------------------------------------------------

create type public.encounter_kind as enum ('in_person', 'home_visit', 'virtual', 'telephonic');

create table public.encounters (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id),
  seen_at      timestamptz not null default now(),
  kind         public.encounter_kind not null default 'home_visit',
  reason       text,              -- the reason given at booking or reception, not the diagnosis
  clinician_id uuid references public.staff (user_id),
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.encounters (patient_id, seen_at desc);

create table public.clinical_notes (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id),
  encounter_id   uuid references public.encounters (id),
  amends_note_id uuid references public.clinical_notes (id),  -- set on an addendum
  body           text not null default '',
  icd10_codes    text[] not null default '{}',
  author         uuid not null default auth.uid() references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  signed_at      timestamptz
);
create index on public.clinical_notes (patient_id, created_at desc);

-- Signed notes are permanent. Corrections are addenda (new notes pointing at the original).
create or replace function public.guard_clinical_note()
returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.signed_at is not null then
    raise exception 'A signed note cannot be changed or deleted. Add an addendum instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then
    if new.author <> old.author or new.patient_id <> old.patient_id or new.created_at <> old.created_at then
      raise exception 'A note''s author, patient and creation time cannot be changed';
    end if;
  end if;
  if new.signed_at is not null then
    if btrim(new.body) = '' then raise exception 'An empty note cannot be signed'; end if;
    new.signed_at := now();   -- the database clock decides when a note was signed
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger guard_clinical_note before insert or update or delete on public.clinical_notes
  for each row execute function public.guard_clinical_note();

create type public.document_kind as enum (
  -- administrative: reception may see these
  'id_document', 'medical_aid_card', 'consent_form', 'other_admin',
  -- clinical: clinicians only
  'lab_result', 'referral_letter', 'script', 'scanned_note', 'imaging', 'sick_note', 'other_clinical'
);

create or replace function public.is_clinical_kind(k public.document_kind)
returns boolean language sql immutable
as $$ select k not in ('id_document', 'medical_aid_card', 'consent_form', 'other_admin') $$;

create table public.documents (
  id            uuid primary key,                 -- made on the device, so the file path is known before upload
  patient_id    uuid not null references public.patients (id),
  encounter_id  uuid references public.encounters (id),
  kind          public.document_kind not null,
  title         text not null,
  document_date date,
  storage_path  text not null unique,             -- in the private 'patient-files' bucket: {patient_id}/{id}.{ext}
  mime_type     text not null,
  size_bytes    bigint check (size_bytes >= 0),
  uploaded_by   uuid not null default auth.uid() references auth.users (id),
  uploaded_at   timestamptz not null default now(),
  constraint path_matches check (storage_path like patient_id::text || '/' || id::text || '%')
);
create index on public.documents (patient_id, uploaded_at desc);

-- Documents are records: never changed or deleted
create or replace function public.guard_document()
returns trigger language plpgsql as $$
begin
  raise exception 'Documents are kept as records and cannot be changed or deleted';
end;
$$;
create trigger guard_document before update or delete on public.documents
  for each row execute function public.guard_document();

-- ---------------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------------

create type public.appointment_status as enum ('booked', 'arrived', 'seen', 'no_show', 'cancelled');
create type public.booking_source as enum ('phone', 'whatsapp', 'email', 'walk_in', 'website', 'other');

create table public.appointments (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid references public.patients (id),   -- null for a caller who isn't registered yet
  caller_name      text,
  caller_phone     text,
  starts_at        timestamptz not null,
  duration_minutes int not null default 15 check (duration_minutes between 5 and 480),
  kind             public.encounter_kind not null default 'home_visit',
  reason           text,
  clinician_id     uuid references public.staff (user_id),
  status           public.appointment_status not null default 'booked',
  source           public.booking_source not null default 'phone',
  encounter_id     uuid references public.encounters (id),
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint who_is_coming check (patient_id is not null or caller_name is not null)
);
create index on public.appointments (starts_at);

-- ---------------------------------------------------------------------------
-- Billing: invoices, lines, claims, payments
-- ---------------------------------------------------------------------------

create type public.invoice_status as enum ('draft', 'issued', 'void');
create type public.bill_to as enum ('patient', 'medical_aid');

create table public.invoices (
  id                  uuid primary key default gen_random_uuid(),
  seq                 int  unique,
  number              text unique,
  status              public.invoice_status not null default 'draft',
  patient_id          uuid not null references public.patients (id),
  encounter_id        uuid references public.encounters (id),
  bill_to             public.bill_to not null default 'patient',
  membership_id       uuid references public.medical_aid_memberships (id),
  patient_snapshot    jsonb,   -- patient as they were when issued
  membership_snapshot jsonb,   -- medical aid details (with scheme name) when issued
  seller_snapshot     jsonb,   -- practice details (incl. bank and VAT) when issued
  issue_date          date,
  due_date            date,
  notes               text,
  vat_rate_bp         int not null default 0 check (vat_rate_bp between 0 and 10000),  -- 0 when not VAT-registered
  subtotal_cents      bigint not null default 0 check (subtotal_cents >= 0),
  vat_cents           bigint not null default 0 check (vat_cents >= 0),
  total_cents         bigint not null default 0 check (total_cents >= 0),
  void_reason         text,
  voided_at           timestamptz,
  created_by          uuid default auth.uid() references auth.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint invoice_number_matches_status check (
    (status = 'draft' and number is null and seq is null)
    or (status <> 'draft' and number is not null and seq is not null and issue_date is not null)
  ),
  constraint void_needs_reason check (status <> 'void' or (void_reason is not null and voided_at is not null)),
  constraint medical_aid_needs_membership check (bill_to = 'patient' or membership_id is not null),
  constraint totals_add_up check (total_cents = subtotal_cents + vat_cents)
);
create index on public.invoices (patient_id);

create table public.invoice_lines (
  id               uuid primary key default gen_random_uuid(),
  invoice_id       uuid not null references public.invoices (id) on delete cascade,
  position         smallint not null default 0,
  service_date     date,
  description      text not null,
  tariff_code      text,                         -- e.g. 0190 (GP consultation)
  icd10_codes      text[] not null default '{}', -- required by medical aids on every claim line
  nappi_code       text,                         -- medicines and consumables
  quantity         numeric(10, 2) not null default 1 check (quantity > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),   -- before VAT
  amount_cents     bigint generated always as (round(quantity * unit_price_cents)::bigint) stored
);
create index on public.invoice_lines (invoice_id);

create type public.claim_status as enum ('submitted', 'paid', 'part_paid', 'rejected');

create table public.claims (
  id               uuid primary key default gen_random_uuid(),
  invoice_id       uuid not null references public.invoices (id),
  membership_id    uuid not null references public.medical_aid_memberships (id),
  submitted_on     date not null default current_date,
  claimed_cents    bigint not null check (claimed_cents > 0),
  status           public.claim_status not null default 'submitted',
  scheme_reference text,
  rejection_reason text,
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint rejection_needs_reason check (status <> 'rejected' or nullif(btrim(rejection_reason), '') is not null)
);
create index on public.claims (invoice_id);

create type public.payment_method as enum ('eft', 'cash', 'card', 'other');
create type public.payer as enum ('patient', 'medical_aid');

create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references public.invoices (id),
  payer        public.payer not null default 'patient',
  claim_id     uuid references public.claims (id),   -- for a scheme payment against a claim
  paid_on      date not null default current_date,
  amount_cents bigint not null check (amount_cents > 0),
  method       public.payment_method not null default 'eft',
  reference    text,
  notes        text,
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  constraint claim_payment_is_scheme check (claim_id is null or payer = 'medical_aid')
);
create index on public.payments (invoice_id);

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------

create type public.expense_category as enum (
  'medical_supplies', 'medication_stock', 'rent', 'utilities', 'salaries', 'locum_fees',
  'professional_fees', 'insurance', 'equipment', 'software_it', 'phone_internet',
  'cleaning_laundry', 'waste_disposal', 'repairs_maintenance', 'travel', 'bank_charges',
  'marketing', 'office_supplies', 'other'
);

create table public.expenses (
  id             uuid primary key default gen_random_uuid(),   -- made on the device for offline capture
  spent_on       date not null default current_date,
  amount_cents   bigint not null check (amount_cents > 0),
  vat_cents      bigint not null default 0 check (vat_cents >= 0),   -- VAT on the supplier's tax invoice, if any
  category       public.expense_category not null,
  supplier       text,
  description    text,
  payment_method public.payment_method not null default 'card',
  receipt_path   text,          -- in the private 'receipts' bucket
  deleted_at     timestamptz,   -- soft delete only: records are kept
  created_by     uuid default auth.uid() references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint vat_within_amount check (vat_cents <= amount_cents)
);
create index on public.expenses (spent_on);

-- ---------------------------------------------------------------------------
-- Logs: every change (audit_log) and every look at clinical information (access_log)
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     text,
  action     text not null,
  old_row    jsonb,
  new_row    jsonb,
  clinical   boolean not null default false,   -- clinical rows are visible to clinicians only
  actor      uuid default auth.uid(),
  at         timestamptz not null default now()
);
create index on public.audit_log (table_name, row_id);

create or replace function public.write_audit_log()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (table_name, row_id, action, old_row, new_row, clinical)
  values (
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'patient_id', v_row ->> 'user_id'),
    tg_op,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end,
    coalesce(tg_argv[0], '') = 'clinical'
  );
  return null;
end;
$$;

create table public.access_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid not null default auth.uid(),
  patient_id uuid not null references public.patients (id),
  action     text not null check (action in ('view_clinical_record', 'view_documents', 'open_document')),
  detail     text
);
create index on public.access_log (patient_id, at desc);

create or replace function public.log_access(p_patient_id uuid, p_action text, p_detail text default null)
returns void language sql security definer set search_path = public
as $$ insert into public.access_log (patient_id, action, detail) values (p_patient_id, p_action, p_detail) $$;
revoke execute on function public.log_access(uuid, text, text) from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['staff', 'practice_settings', 'schemes', 'patients', 'medical_aid_memberships',
                           'encounters', 'documents', 'appointments', 'invoices', 'invoice_lines', 'claims',
                           'payments', 'expenses'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit_log()', t);
  end loop;
  foreach t in array array['patient_clinical', 'clinical_notes'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit_log(''clinical'')', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['practice_settings', 'patients', 'medical_aid_memberships', 'encounters',
                           'appointments', 'invoices', 'claims', 'expenses'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Invoice rules
-- ---------------------------------------------------------------------------

-- New invoices are drafts and take the current VAT setting; only issue_invoice() issues, only void_invoice() voids
create or replace function public.guard_invoice()
returns trigger language plpgsql as $$
declare
  frozen text[] := array['status', 'void_reason', 'voided_at', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New invoices must start as drafts';
    end if;
    new.vat_rate_bp := (select case when vat_registered then vat_rate_bp else 0 end from public.practice_settings where id = 1);
    new.subtotal_cents := 0; new.vat_cents := 0; new.total_cents := 0;
    return new;
  end if;

  if old.status = 'draft' then
    if new.status = 'issued' and coalesce(current_setting('app.issuing', true), '') <> 'on' then
      raise exception 'Use issue_invoice() to issue an invoice';
    end if;
    if new.status = 'void' then
      raise exception 'Delete a draft instead of voiding it';
    end if;
    if coalesce(current_setting('app.issuing', true), '') <> 'on' and coalesce(current_setting('app.totals', true), '') <> 'on'
       and (new.vat_rate_bp, new.subtotal_cents, new.vat_cents, new.total_cents)
           is distinct from (old.vat_rate_bp, old.subtotal_cents, old.vat_cents, old.total_cents) then
      raise exception 'Invoice totals and VAT are worked out by the database';
    end if;
    return new;
  end if;

  if old.status = 'issued'
     and new.status = 'void'
     and coalesce(current_setting('app.voiding', true), '') = 'on'
     and (to_jsonb(new) - frozen) = (to_jsonb(old) - frozen) then
    return new;
  end if;

  raise exception 'Invoice % is %: it cannot be changed. Void it and issue a new one.', old.number, old.status;
end;
$$;
create trigger guard_invoice before insert or update on public.invoices
  for each row execute function public.guard_invoice();

-- Lines can only change while their invoice is a draft
create or replace function public.guard_invoice_lines()
returns trigger language plpgsql as $$
declare
  v_status public.invoice_status;
begin
  select status into v_status from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if tg_op = 'UPDATE' and new.invoice_id <> old.invoice_id then
    raise exception 'A line cannot be moved to another invoice';
  end if;
  -- v_status is null while a draft is being deleted (cascade)
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Lines of an issued or void invoice cannot be changed';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_invoice_lines before insert or update or delete on public.invoice_lines
  for each row execute function public.guard_invoice_lines();

-- Subtotal, VAT and total, from the lines and the invoice's VAT rate (VAT rounded once, on the subtotal)
create or replace function public.apply_invoice_totals(p_invoice_id uuid)
returns void language plpgsql as $$
declare
  v_sub bigint;
begin
  select coalesce(sum(amount_cents), 0) into v_sub from public.invoice_lines where invoice_id = p_invoice_id;
  perform set_config('app.totals', 'on', true);
  update public.invoices
  set subtotal_cents = v_sub,
      vat_cents      = round(v_sub * vat_rate_bp / 10000.0)::bigint,
      total_cents    = v_sub + round(v_sub * vat_rate_bp / 10000.0)::bigint
  where id = p_invoice_id and status = 'draft';
  perform set_config('app.totals', 'off', true);
end;
$$;

create or replace function public.recalc_invoice_total()
returns trigger language plpgsql as $$
begin
  perform public.apply_invoice_totals(coalesce(new.invoice_id, old.invoice_id));
  return null;
end;
$$;
create trigger recalc_invoice_total after insert or update or delete on public.invoice_lines
  for each row execute function public.recalc_invoice_total();

-- Medical aid on an invoice must belong to that invoice's patient
create or replace function public.guard_invoice_membership()
returns trigger language plpgsql as $$
begin
  if new.membership_id is not null and not exists (
    select 1 from public.medical_aid_memberships where id = new.membership_id and patient_id = new.patient_id
  ) then
    raise exception 'That medical aid belongs to a different patient';
  end if;
  return new;
end;
$$;
create trigger guard_invoice_membership before insert or update on public.invoices
  for each row execute function public.guard_invoice_membership();

-- Claims and payments only against issued invoices
create or replace function public.guard_claim()
returns trigger language plpgsql as $$
declare
  v_inv public.invoices;
begin
  select * into v_inv from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if v_inv.status is distinct from 'issued' then
    raise exception 'Claims can only be made for issued invoices';
  end if;
  if tg_op <> 'DELETE' then
    if not exists (select 1 from public.medical_aid_memberships where id = new.membership_id and patient_id = v_inv.patient_id) then
      raise exception 'That medical aid belongs to a different patient';
    end if;
    if tg_op = 'UPDATE' and new.invoice_id <> old.invoice_id then
      raise exception 'A claim cannot be moved to another invoice';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_claim before insert or update or delete on public.claims
  for each row execute function public.guard_claim();

create or replace function public.guard_payment()
returns trigger language plpgsql as $$
declare
  v_status public.invoice_status;
begin
  select status into v_status from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if v_status is distinct from 'issued' then
    raise exception 'Payments can only be recorded against issued invoices';
  end if;
  if tg_op <> 'DELETE' and new.claim_id is not null
     and not exists (select 1 from public.claims where id = new.claim_id and invoice_id = new.invoice_id) then
    raise exception 'That claim belongs to a different invoice';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_payment before insert or update or delete on public.payments
  for each row execute function public.guard_payment();

-- ---------------------------------------------------------------------------
-- Actions (called from the app with supabase.rpc)
-- ---------------------------------------------------------------------------

create or replace function public.issue_invoice(p_invoice_id uuid, p_issue_date date default current_date)
returns public.invoices
language plpgsql security definer set search_path = public
as $$
declare
  v_inv        public.invoices;
  v_settings   public.practice_settings;
  v_patient    public.patients;
  v_membership jsonb;
  v_seq        int;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'Only drafts can be issued';
  end if;
  if not exists (select 1 from public.invoice_lines where invoice_id = p_invoice_id) then
    raise exception 'Add at least one line before issuing';
  end if;

  select * into v_settings from public.practice_settings where id = 1;
  select * into v_patient from public.patients where id = v_inv.patient_id;
  select to_jsonb(m) || jsonb_build_object('scheme_name', s.name) into v_membership
  from public.medical_aid_memberships m join public.schemes s on s.id = m.scheme_id
  where m.id = v_inv.membership_id;

  if v_inv.bill_to = 'medical_aid' and exists (
    select 1 from public.invoice_lines where invoice_id = p_invoice_id and cardinality(icd10_codes) = 0
  ) then
    raise exception 'Medical aids need an ICD-10 code on every line';
  end if;

  perform set_config('app.issuing', 'on', true);

  -- VAT follows the practice's setting on the day the invoice is issued
  update public.invoices
  set vat_rate_bp = case when v_settings.vat_registered then v_settings.vat_rate_bp else 0 end
  where id = p_invoice_id;
  perform public.apply_invoice_totals(p_invoice_id);

  v_seq := public.next_counter('invoice');

  update public.invoices
  set status              = 'issued',
      seq                 = v_seq,
      number              = public.pad_number(v_settings.invoice_prefix, v_seq, 4),
      issue_date          = p_issue_date,
      due_date            = p_issue_date + v_settings.payment_terms_days,
      patient_snapshot    = to_jsonb(v_patient),
      membership_snapshot = v_membership,
      seller_snapshot     = to_jsonb(v_settings)
  where id = p_invoice_id
  returning * into v_inv;

  perform set_config('app.issuing', 'off', true);
  return v_inv;
end;
$$;

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql security definer set search_path = public
as $$
declare
  v_inv public.invoices;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void an invoice';
  end if;
  if exists (select 1 from public.payments where invoice_id = p_invoice_id) then
    raise exception 'This invoice has payments recorded. Remove them before voiding.';
  end if;
  if exists (select 1 from public.claims where invoice_id = p_invoice_id) then
    raise exception 'This invoice has a medical aid claim. Remove the claim before voiding.';
  end if;

  perform set_config('app.voiding', 'on', true);

  update public.invoices
  set status = 'void', void_reason = btrim(p_reason), voided_at = now()
  where id = p_invoice_id and status = 'issued'
  returning * into v_inv;

  -- Check before any PERFORM: PERFORM resets FOUND
  if not found then
    raise exception 'Only issued invoices can be voided';
  end if;

  perform set_config('app.voiding', 'off', true);
  return v_inv;
end;
$$;

-- Clinical record: the only way to read clinical information. Every call is logged.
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
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.save_clinical_summary(p_patient_id uuid, p_allergies text, p_chronic_conditions text, p_current_medication text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  insert into public.patient_clinical (patient_id, allergies, chronic_conditions, current_medication)
  values (p_patient_id, nullif(btrim(p_allergies), ''), nullif(btrim(p_chronic_conditions), ''), nullif(btrim(p_current_medication), ''))
  on conflict (patient_id) do update
  set allergies = excluded.allergies, chronic_conditions = excluded.chronic_conditions,
      current_medication = excluded.current_medication, updated_by = auth.uid(), updated_at = now();
end;
$$;

-- Create (p_note_id null) or edit a draft note. Addenda: pass p_amends_note_id (a signed note of the same patient).
create or replace function public.save_note(
  p_note_id uuid, p_patient_id uuid, p_encounter_id uuid, p_body text, p_icd10_codes text[], p_amends_note_id uuid default null)
returns public.clinical_notes
language plpgsql security definer set search_path = public
as $$
declare
  v_note public.clinical_notes;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if p_encounter_id is not null and not exists (select 1 from public.encounters where id = p_encounter_id and patient_id = p_patient_id) then
    raise exception 'That visit belongs to a different patient';
  end if;
  if p_amends_note_id is not null and not exists (
    select 1 from public.clinical_notes where id = p_amends_note_id and patient_id = p_patient_id and signed_at is not null
  ) then
    raise exception 'An addendum must refer to a signed note of the same patient';
  end if;

  if p_note_id is null then
    insert into public.clinical_notes (patient_id, encounter_id, amends_note_id, body, icd10_codes)
    values (p_patient_id, p_encounter_id, p_amends_note_id, coalesce(p_body, ''), coalesce(p_icd10_codes, '{}'))
    returning * into v_note;
  else
    select * into v_note from public.clinical_notes where id = p_note_id for update;
    if not found or v_note.author <> auth.uid() then
      raise exception 'Only the author can edit a draft note';
    end if;
    update public.clinical_notes
    set encounter_id = p_encounter_id, amends_note_id = p_amends_note_id,
        body = coalesce(p_body, ''), icd10_codes = coalesce(p_icd10_codes, '{}')
    where id = p_note_id
    returning * into v_note;   -- the trigger refuses if it is already signed
  end if;
  return v_note;
end;
$$;

create or replace function public.sign_note(p_note_id uuid)
returns public.clinical_notes
language plpgsql security definer set search_path = public
as $$
declare
  v_note public.clinical_notes;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_note from public.clinical_notes where id = p_note_id for update;
  if not found or v_note.author <> auth.uid() then
    raise exception 'Only the author can sign a note';
  end if;
  update public.clinical_notes set signed_at = now() where id = p_note_id returning * into v_note;
  return v_note;
end;
$$;

create or replace function public.delete_draft_note(p_note_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_note public.clinical_notes;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  select * into v_note from public.clinical_notes where id = p_note_id for update;
  if not found or v_note.author <> auth.uid() then
    raise exception 'Only the author can delete a draft note';
  end if;
  delete from public.clinical_notes where id = p_note_id;   -- the trigger refuses if it is signed
end;
$$;

-- Documents: register first, then upload the file to the returned storage_path
create or replace function public.add_document(
  p_id uuid, p_patient_id uuid, p_encounter_id uuid, p_kind public.document_kind, p_title text,
  p_document_date date, p_extension text, p_mime_type text, p_size_bytes bigint)
returns public.documents
language plpgsql security definer set search_path = public
as $$
declare
  v_doc public.documents;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if public.is_clinical_kind(p_kind) and not public.is_clinician() then
    raise exception 'Not allowed: only clinicians can add clinical documents';
  end if;
  if p_extension !~ '^[a-z0-9]{1,5}$' then
    raise exception 'Unsupported file type';
  end if;
  if p_encounter_id is not null and not exists (select 1 from public.encounters where id = p_encounter_id and patient_id = p_patient_id) then
    raise exception 'That visit belongs to a different patient';
  end if;
  insert into public.documents (id, patient_id, encounter_id, kind, title, document_date, storage_path, mime_type, size_bytes)
  values (p_id, p_patient_id, p_encounter_id, p_kind, coalesce(nullif(btrim(p_title), ''), p_kind::text), p_document_date,
          p_patient_id::text || '/' || p_id::text || '.' || p_extension, p_mime_type, p_size_bytes)
  returning * into v_doc;
  return v_doc;
end;
$$;

-- A patient's documents: clinicians see all (logged); reception sees administrative ones only
create or replace function public.patient_documents(p_patient_id uuid)
returns setof public.documents
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if public.is_clinician() then
    perform public.log_access(p_patient_id, 'view_documents');
    return query select * from public.documents where patient_id = p_patient_id order by uploaded_at desc;
  else
    return query select * from public.documents
                 where patient_id = p_patient_id and not public.is_clinical_kind(kind) order by uploaded_at desc;
  end if;
end;
$$;

-- Called by the app just before it opens a file (and the storage policy below decides who may)
create or replace function public.log_document_open(p_document_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_doc public.documents;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  select * into v_doc from public.documents where id = p_document_id;
  if not found or (public.is_clinical_kind(v_doc.kind) and not public.is_clinician()) then
    raise exception 'Document not found';
  end if;
  perform public.log_access(v_doc.patient_id, 'open_document', v_doc.title);
end;
$$;

-- ---------------------------------------------------------------------------
-- Views (security_invoker so RLS applies to whoever queries them)
-- ---------------------------------------------------------------------------

create view public.invoice_balances with (security_invoker = true) as
select
  i.id,
  i.number,
  i.status,
  i.patient_id,
  coalesce(i.patient_snapshot ->> 'first_name', p.first_name) || ' ' ||
    coalesce(i.patient_snapshot ->> 'last_name', p.last_name)  as patient_name,
  p.file_no,
  i.bill_to,
  i.issue_date,
  i.due_date,
  i.subtotal_cents,
  i.vat_cents,
  i.total_cents,
  coalesce(pay.paid_cents, 0)                                as paid_cents,
  coalesce(pay.scheme_paid_cents, 0)                         as scheme_paid_cents,
  i.total_cents - coalesce(pay.paid_cents, 0)                as balance_cents,
  (i.status = 'issued'
   and i.total_cents - coalesce(pay.paid_cents, 0) > 0
   and i.due_date < current_date)                            as is_overdue
from public.invoices i
join public.patients p on p.id = i.patient_id
left join (
  select invoice_id,
         sum(amount_cents) as paid_cents,
         sum(amount_cents) filter (where payer = 'medical_aid') as scheme_paid_cents
  from public.payments group by invoice_id
) pay on pay.invoice_id = i.id;

-- Money in (payments received) and money out (expenses), one row per entry
create view public.ledger with (security_invoker = true) as
select
  p.paid_on                                   as entry_date,
  'income'::text                              as kind,
  p.amount_cents,
  i.number                                    as reference,
  case when p.payer = 'medical_aid' then coalesce(i.membership_snapshot ->> 'scheme_name', 'Medical aid')
       else (i.patient_snapshot ->> 'first_name') || ' ' || (i.patient_snapshot ->> 'last_name') end as party,
  p.payer::text                               as category,
  p.method::text                              as method,
  null::text                                  as receipt_path,
  p.id                                        as source_id
from public.payments p
join public.invoices i on i.id = p.invoice_id
union all
select
  e.spent_on,
  'expense',
  e.amount_cents,
  null,
  e.supplier,
  e.category::text,
  e.payment_method::text,
  e.receipt_path,
  e.id
from public.expenses e
where e.deleted_at is null;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.staff                   enable row level security;
alter table public.practice_settings       enable row level security;
alter table public.counters                enable row level security;  -- no policies: hidden
alter table public.schemes                 enable row level security;
alter table public.patients                enable row level security;
alter table public.patient_clinical        enable row level security;  -- no policies: RPCs only
alter table public.medical_aid_memberships enable row level security;
alter table public.encounters              enable row level security;
alter table public.clinical_notes          enable row level security;  -- no policies: RPCs only
alter table public.documents               enable row level security;  -- no policies: RPCs only
alter table public.appointments            enable row level security;
alter table public.invoices                enable row level security;
alter table public.invoice_lines           enable row level security;
alter table public.claims                  enable row level security;
alter table public.payments                enable row level security;
alter table public.expenses                enable row level security;
alter table public.audit_log               enable row level security;
alter table public.access_log              enable row level security;

create policy staff_read    on public.staff for select to authenticated using (public.is_staff());
create policy admin_write   on public.staff for all    to authenticated using (public.is_admin()) with check (public.is_admin());

create policy staff_read    on public.practice_settings for select to authenticated using (public.is_staff());
create policy admin_update  on public.practice_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy staff_read    on public.schemes for select to authenticated using (public.is_staff());
create policy staff_insert  on public.schemes for insert to authenticated with check (public.is_staff());
create policy staff_update  on public.schemes for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Patients: archive instead of deleting (no delete policy)
create policy staff_read    on public.patients for select to authenticated using (public.is_staff());
create policy staff_insert  on public.patients for insert to authenticated with check (public.is_staff());
create policy staff_update  on public.patients for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy staff_read    on public.medical_aid_memberships for select to authenticated using (public.is_staff());
create policy staff_insert  on public.medical_aid_memberships for insert to authenticated with check (public.is_staff());
create policy staff_update  on public.medical_aid_memberships for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy staff_all     on public.encounters    for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy staff_all     on public.appointments  for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy staff_all     on public.invoice_lines for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy staff_all     on public.claims        for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy staff_all     on public.payments      for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy staff_read    on public.invoices for select to authenticated using (public.is_staff());
create policy staff_insert  on public.invoices for insert to authenticated with check (public.is_staff());
create policy staff_update  on public.invoices for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy staff_delete_drafts on public.invoices for delete to authenticated using (public.is_staff() and status = 'draft');

-- Expenses: no delete policy, so rows are soft-deleted with deleted_at
create policy staff_read    on public.expenses for select to authenticated using (public.is_staff());
create policy staff_insert  on public.expenses for insert to authenticated with check (public.is_staff());
create policy staff_update  on public.expenses for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Logs: admins read the change log (clinical entries only if they are also clinicians) and the access log
create policy admin_read    on public.audit_log  for select to authenticated using (public.is_admin() and (not clinical or public.is_clinician()));
create policy admin_read    on public.access_log for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Storage: private buckets. Nobody can delete or replace files.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('patient-files', 'patient-files', false), ('receipts', 'receipts', false);

-- Which kind of document a stored file is (null when it isn't registered). Policies can't read the
-- documents table themselves: it has no policies, so this helper looks it up.
create or replace function public.patient_file_kind(p_path text)
returns public.document_kind language sql stable security definer set search_path = public
as $$ select kind from public.documents where storage_path = p_path $$;

-- Patient files: upload only to a path registered with add_document(); clinicians open any,
-- reception uploads and opens administrative documents only
create policy patient_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'patient-files' and public.is_staff()
  and public.patient_file_kind(name) is not null
  and (not public.is_clinical_kind(public.patient_file_kind(name)) or public.is_clinician())
);
create policy patient_files_read on storage.objects for select to authenticated using (
  bucket_id = 'patient-files' and public.is_staff()
  and public.patient_file_kind(name) is not null
  and (not public.is_clinical_kind(public.patient_file_kind(name)) or public.is_clinician())
);

create policy receipts_read   on storage.objects for select to authenticated using (bucket_id = 'receipts' and public.is_staff());
create policy receipts_insert on storage.objects for insert to authenticated with check (bucket_id = 'receipts' and public.is_staff());
create policy receipts_update on storage.objects for update to authenticated using (bucket_id = 'receipts' and public.is_staff());
