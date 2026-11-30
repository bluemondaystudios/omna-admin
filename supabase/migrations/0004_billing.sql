-- Omnacare Administrative, phase 3: billing support
--   * icd10_codes: the SA ICD-10 Master Industry Table (MIT), imported by an admin from the Department of Health file
--   * billing_items: the practice's own price list (tariff code, description, price)
--   * visit_billing_codes(): ICD-10 codes from a visit's signed notes, for the invoice (codes only, never note text)
--   * issue_invoice(): medical aid invoices need the practice number, and valid ICD-10 codes once the MIT is imported

-- ---------------------------------------------------------------------------
-- ICD-10 Master Industry Table
-- ---------------------------------------------------------------------------

create table public.icd10_codes (
  code           text primary key,
  description    text not null,
  valid_clinical boolean not null default true,   -- may be used on a claim at all
  valid_primary  boolean not null default true,   -- may be the first (main) code on a line
  gender         text,                            -- M / F restriction, if any
  updated_at     timestamptz not null default now()
);
create index icd10_codes_description_idx on public.icd10_codes (lower(description));

alter table public.practice_settings
  add column icd10_source      text,          -- e.g. the file name and version imported
  add column icd10_imported_at timestamptz;

-- Replace the whole list in one go (the app sends the parsed rows in batches; the first batch has p_replace = true)
create or replace function public.import_icd10_codes(p_rows jsonb, p_replace boolean default false, p_source text default null)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can import the ICD-10 list';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Expected a list of codes';
  end if;
  if p_replace then
    delete from public.icd10_codes;
  end if;
  insert into public.icd10_codes (code, description, valid_clinical, valid_primary, gender)
  select upper(btrim(r ->> 'code')), btrim(r ->> 'description'),
         coalesce((r ->> 'valid_clinical')::boolean, true), coalesce((r ->> 'valid_primary')::boolean, true),
         nullif(btrim(r ->> 'gender'), '')
  from jsonb_array_elements(p_rows) r
  where nullif(btrim(r ->> 'code'), '') is not null and nullif(btrim(r ->> 'description'), '') is not null
  on conflict (code) do update
    set description = excluded.description, valid_clinical = excluded.valid_clinical,
        valid_primary = excluded.valid_primary, gender = excluded.gender, updated_at = now();
  get diagnostics v_count = row_count;
  if p_source is not null then
    update public.practice_settings set icd10_source = p_source, icd10_imported_at = now() where id = 1;
  end if;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Price list
-- ---------------------------------------------------------------------------

create table public.billing_items (
  id               uuid primary key default gen_random_uuid(),
  description      text not null,
  tariff_code      text,
  nappi_code       text,
  unit_price_cents bigint not null check (unit_price_cents >= 0),   -- before VAT
  active           boolean not null default true,
  position         smallint not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger set_updated_at before update on public.billing_items for each row execute function public.set_updated_at();
create trigger audit after insert or update or delete on public.billing_items for each row execute function public.write_audit_log();

-- ---------------------------------------------------------------------------
-- ICD-10 codes of a visit (from its signed notes), for billing. Codes only, never note text.
-- ---------------------------------------------------------------------------

create or replace function public.visit_billing_codes(p_encounter_id uuid)
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(distinct c order by c), '{}')
  from public.clinical_notes n, unnest(n.icd10_codes) c
  where public.is_staff() and n.encounter_id = p_encounter_id and n.signed_at is not null;
$$;

-- ---------------------------------------------------------------------------
-- Problems with a draft's ICD-10 codes, in plain language (empty when fine). Used by issue_invoice()
-- and by the app to warn before issuing. Checks against the MIT only once it has been imported.
-- ---------------------------------------------------------------------------

create or replace function public.invoice_code_problems(p_invoice_id uuid)
returns text[]
language plpgsql stable security definer set search_path = public
as $$
declare
  v_inv      public.invoices;
  v_problems text[] := '{}';
  v_line     record;
  v_code     text;
  v_mit      boolean := exists (select 1 from public.icd10_codes);
  v_row      public.icd10_codes;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found or v_inv.bill_to <> 'medical_aid' then
    return v_problems;
  end if;
  for v_line in select * from public.invoice_lines where invoice_id = p_invoice_id order by position, id loop
    if cardinality(v_line.icd10_codes) = 0 then
      v_problems := v_problems || format('“%s” has no ICD-10 code', v_line.description);
      continue;
    end if;
    if not v_mit then continue; end if;
    for i in 1 .. cardinality(v_line.icd10_codes) loop
      v_code := v_line.icd10_codes[i];
      select * into v_row from public.icd10_codes where code = v_code;
      if not found then
        v_problems := v_problems || format('%s on “%s” isn''t in the ICD-10 list', v_code, v_line.description);
      elsif not v_row.valid_clinical then
        v_problems := v_problems || format('%s on “%s” isn''t valid for claims: use a more specific code', v_code, v_line.description);
      elsif i = 1 and not v_row.valid_primary then
        v_problems := v_problems || format('%s on “%s” can''t be the first code: put the main diagnosis first', v_code, v_line.description);
      end if;
    end loop;
  end loop;
  return v_problems;
end;
$$;

-- ---------------------------------------------------------------------------
-- issue_invoice(): as in 0001, plus the medical aid checks above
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
  v_problems   text[];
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

  if v_inv.bill_to = 'medical_aid' then
    if nullif(btrim(v_settings.practice_no), '') is null then
      raise exception 'Add the practice number (BHF/PCNS) in Settings before billing a medical aid';
    end if;
    if exists (select 1 from public.invoice_lines where invoice_id = p_invoice_id and cardinality(icd10_codes) = 0) then
      raise exception 'Medical aids need an ICD-10 code on every line';
    end if;
    v_problems := public.invoice_code_problems(p_invoice_id);
    if cardinality(v_problems) > 0 then
      raise exception 'Check the ICD-10 codes: %', array_to_string(v_problems, '; ');
    end if;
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

-- ---------------------------------------------------------------------------
-- Security and rights
-- ---------------------------------------------------------------------------

alter table public.icd10_codes   enable row level security;
alter table public.billing_items enable row level security;

create policy staff_read  on public.icd10_codes   for select to authenticated using (public.is_staff());
create policy staff_read  on public.billing_items for select to authenticated using (public.is_staff());
create policy admin_write on public.billing_items for all    to authenticated using (public.is_admin()) with check (public.is_admin());

grant select                         on public.icd10_codes   to authenticated;   -- written only by import_icd10_codes()
grant select, insert, update, delete on public.billing_items to authenticated;   -- writes: admins (policy)

revoke execute on function public.import_icd10_codes(jsonb, boolean, text) from public, anon;
revoke execute on function public.visit_billing_codes(uuid) from public, anon;
revoke execute on function public.invoice_code_problems(uuid) from public, anon;
grant execute on function public.import_icd10_codes(jsonb, boolean, text) to authenticated;
grant execute on function public.visit_billing_codes(uuid) to authenticated;
grant execute on function public.invoice_code_problems(uuid) to authenticated;
-- issue_invoice keeps its grant from 0001 (create or replace keeps privileges)
