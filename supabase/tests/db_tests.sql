\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
-- Omnacare Administrative: database rule tests. Last line must be: ALL TESTS PASSED

create function pg_temp.expect_error(q text, pat text) returns void language plpgsql as $f$
begin
  execute q;
  raise exception 'EXPECTED ERROR NOT RAISED: %', q;
exception when others then
  if sqlerrm like 'EXPECTED ERROR NOT RAISED%' then raise; end if;
  if sqlerrm !~* pat then raise exception 'Wrong error for [%]: %', q, sqlerrm; end if;
  raise notice 'ok, refused: %', left(sqlerrm, 90);
end $f$;

-- Pretend to be a signed-in user. aal2 = passed the authenticator-app step.
create function pg_temp.sign_in(p_user text, p_aal text default 'aal2') returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'aal', p_aal)::text, false);
$f$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $f$
begin
  if cond is not true then raise exception 'FAILED: %', msg; end if;
  raise notice 'ok, %', msg;
end $f$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- D = doctor (clinician, admin) · N = nurse (clinician) · R = reception · V = developer (reception, admin) · X = stranger
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000d', 'doctor@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'nurse@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'reception@example.com'),
  ('00000000-0000-0000-0000-00000000000f', 'dev@example.com'),
  ('00000000-0000-0000-0000-0000000000ff', 'stranger@example.com'),
  ('00000000-0000-0000-0000-0000000000aa', 'Sister@Example.com');   -- has a login, not yet staff
insert into public.staff (user_id, display_name, role, is_admin) values
  ('00000000-0000-0000-0000-00000000000d', 'Dr Test', 'clinician', true),
  ('00000000-0000-0000-0000-00000000000e', 'Nurse Test', 'clinician', false),
  ('00000000-0000-0000-0000-00000000000c', 'Reception Test', 'reception', false),
  ('00000000-0000-0000-0000-00000000000f', 'Developer', 'reception', true);

-- These tests start with the authenticator step required (the setting is off by default; see below)
update public.practice_settings set require_mfa = true;

set role authenticated;

-- ===== Second sign-in step (MFA) is required, when the practice turns it on =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c', 'aal1');
select pg_temp.ok((select role = 'reception' and not mfa_ok from whoami()), 'whoami works before MFA and says MFA is still needed');
select pg_temp.ok((select count(*) from practice_settings) = 0, 'staff see nothing until they pass MFA');
select pg_temp.expect_error($q$ insert into patients (first_name, last_name) values ('a', 'b') $q$, 'row-level security');

-- ===== Reception (with MFA): patients and medical aid =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
insert into patients (id, first_name, last_name, id_number, phone) values
  ('a0000000-0000-0000-0000-000000000001', 'Thandi', 'Mokoena', '8001015009087', '082 000 0001'),
  ('a0000000-0000-0000-0000-000000000002', 'Sipho', 'Dlamini', '7502025009088', '082 000 0002');
select pg_temp.expect_error($q$ insert into patients (first_name, last_name, id_number) values ('Dup', 'Licate', '8001015009087') $q$, 'duplicate key');
insert into patients (id, first_name, last_name) values ('a0000000-0000-0000-0000-000000000003', 'Lerato', 'Nkosi');
select pg_temp.ok(array(select file_no from patients order by file_no) = array['OC-00001', 'OC-00002', 'OC-00003'],
                  'file numbers OC-00001..3, no gap from the failed insert');
select pg_temp.expect_error($q$ update patients set file_no = 'OC-09999' where id = 'a0000000-0000-0000-0000-000000000001' $q$, 'cannot be changed');
select pg_temp.expect_error($q$ delete from patients where id = 'a0000000-0000-0000-0000-000000000003' $q$, 'permission denied');

insert into medical_aid_memberships (id, patient_id, scheme_id, plan, member_no, dependant_code)
select 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', id, 'Classic Saver', '123456789', '00'
from schemes where name = 'Discovery Health';
select pg_temp.expect_error($q$ insert into medical_aid_memberships (patient_id, scheme_id, member_no, is_main_member)
  select 'a0000000-0000-0000-0000-000000000002', id, '555', false from schemes limit 1 $q$, 'main_member_details');

-- Reception can't reach clinical information
select pg_temp.expect_error($q$ select patient_clinical_record('a0000000-0000-0000-0000-000000000001') $q$, 'clinicians only');
select pg_temp.expect_error($q$ select * from clinical_notes $q$, 'permission denied');
select pg_temp.expect_error($q$ select * from patient_clinical $q$, 'permission denied');
select pg_temp.expect_error($q$ select * from documents $q$, 'permission denied');
select pg_temp.expect_error($q$ select save_note(null, 'a0000000-0000-0000-0000-000000000001', null, 'x', '{}') $q$, 'clinicians only');
select pg_temp.expect_error($q$ select add_document('c0000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000001', null, 'lab_result', 'FBC', null, 'pdf', 'application/pdf', 1000) $q$, 'only clinicians');

-- Reception adds an administrative document (medical aid card) and uploads it
select storage_path as card_path from add_document('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', null,
  'medical_aid_card', 'Discovery card', current_date, 'jpg', 'image/jpeg', 120000);
insert into storage.objects (bucket_id, name) values
  ('patient-files', 'a0000000-0000-0000-0000-000000000001/c0000000-0000-0000-0000-000000000001.jpg');
select pg_temp.expect_error($q$ insert into storage.objects (bucket_id, name) values ('patient-files', 'a0000000-0000-0000-0000-000000000001/unregistered.pdf') $q$, 'row-level security');
select pg_temp.expect_error($q$ select add_document('c0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000001', null, 'other_admin', 'x', null, '../x', 'text/plain', 1) $q$, 'Unsupported file type');

-- Visit (encounter) created at reception
insert into encounters (id, patient_id, reason, clinician_id) values
  ('e0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Follow-up: blood pressure', '00000000-0000-0000-0000-00000000000d');

-- ===== Doctor: clinical notes and documents =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select save_clinical_summary('a0000000-0000-0000-0000-000000000001', 'Penicillin', 'Hypertension', 'Amlodipine 5mg daily');
select pg_temp.ok((select patient_clinical_record('a0000000-0000-0000-0000-000000000001') #>> '{summary,allergies}') = 'Penicillin',
                  'doctor reads the clinical summary');

create temp table t_note (id uuid);
grant all on t_note to authenticated;
insert into t_note select id from save_note(null, 'a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'BP 150/95. Draft.', '{I10}');
select save_note((select id from t_note), 'a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'BP 150/95. Continue amlodipine, recheck in 4 weeks.', '{I10}');
select pg_temp.expect_error($q$ select save_note(null, 'a0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000001', 'x', '{}') $q$, 'different patient');

-- The nurse can't see the doctor's unsigned draft, and can't edit or sign it
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok(jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'notes') = 0,
                  'another clinician cannot see an unsigned draft');
select pg_temp.expect_error(format($q$ select sign_note(%L) $q$, (select id from t_note)), 'Only the author');
select pg_temp.expect_error(format($q$ select save_note(%L, 'a0000000-0000-0000-0000-000000000001', null, 'hijack', '{}') $q$, (select id from t_note)), 'Only the author');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($q$ select sign_note(id) from save_note(null, 'a0000000-0000-0000-0000-000000000001', null, '   ', '{}') $q$, 'empty note');
select sign_note((select id from t_note));
select pg_temp.expect_error(format($q$ select save_note(%L, 'a0000000-0000-0000-0000-000000000001', null, 'changed', '{}') $q$, (select id from t_note)), 'signed note cannot be changed');
select pg_temp.expect_error(format($q$ select delete_draft_note(%L) $q$, (select id from t_note)), 'signed note cannot be changed');
select sign_note(id) from save_note(null, 'a0000000-0000-0000-0000-000000000001', null, 'Addendum: patient reports dizziness on amlodipine.', '{}', (select id from t_note));
select pg_temp.expect_error($q$ select save_note(null, 'a0000000-0000-0000-0000-000000000002', null, 'x', '{}', (select id from t_note)) $q$, 'same patient');

-- Draft notes can be deleted by their author
select delete_draft_note(id) from save_note(null, 'a0000000-0000-0000-0000-000000000001', null, 'scratch', '{}');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok(jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'notes') = 2,
                  'signed note and its addendum visible to the nurse');

-- Clinical document: registered, uploaded, listed
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select add_document('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001',
  'lab_result', 'Lipogram', current_date, 'pdf', 'application/pdf', 80000);
insert into storage.objects (bucket_id, name) values
  ('patient-files', 'a0000000-0000-0000-0000-000000000001/c0000000-0000-0000-0000-000000000002.pdf');
select pg_temp.ok((select count(*) from patient_documents('a0000000-0000-0000-0000-000000000001')) = 2, 'doctor sees both documents');
select log_document_open('c0000000-0000-0000-0000-000000000002');
do $$ declare n int; begin
  delete from storage.objects where bucket_id = 'patient-files';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'patient files cannot be deleted');
end $$;

-- Reception sees only the administrative document, in the list and in storage
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from patient_documents('a0000000-0000-0000-0000-000000000001')) = 1, 'reception sees only the medical aid card');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'patient-files') = 1, 'reception can open only the administrative file');
select pg_temp.expect_error($q$ select log_document_open('c0000000-0000-0000-0000-000000000002') $q$, 'not found');

-- ===== Billing (reception) =====
insert into invoices (id, patient_id, encounter_id) values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001');
insert into invoice_lines (invoice_id, position, description, tariff_code, icd10_codes, quantity, unit_price_cents) values
  ('10000000-0000-0000-0000-000000000001', 1, 'GP consultation', '0190', '{I10}', 1, 52000),
  ('10000000-0000-0000-0000-000000000001', 2, 'Blood glucose test', '4057', '{I10}', 1, 9550);
select pg_temp.ok((select (subtotal_cents, vat_cents, total_cents) = (61550::bigint, 0::bigint, 61550::bigint) from invoices where id = '10000000-0000-0000-0000-000000000001'),
                  'not VAT-registered: total = R615.50, no VAT');
select pg_temp.expect_error($q$ update invoices set total_cents = 1, subtotal_cents = 1 where id = '10000000-0000-0000-0000-000000000001' $q$, 'worked out by the database');
select pg_temp.expect_error($q$ insert into invoices (patient_id, bill_to) values ('a0000000-0000-0000-0000-000000000002', 'medical_aid') $q$, 'medical_aid_needs_membership');
select pg_temp.expect_error($q$ insert into invoices (patient_id, bill_to, membership_id) values ('a0000000-0000-0000-0000-000000000002', 'medical_aid', 'b0000000-0000-0000-0000-000000000001') $q$, 'different patient');
select pg_temp.expect_error($q$ update invoices set status = 'issued', seq = 9, number = 'INV-0009', issue_date = current_date where id = '10000000-0000-0000-0000-000000000001' $q$, 'issue_invoice');
select pg_temp.ok((select number = 'INV-0001' and seller_snapshot ->> 'vat_registered' = 'false' from issue_invoice('10000000-0000-0000-0000-000000000001')),
                  'issued as INV-0001 with the practice details captured');
select pg_temp.expect_error($q$ update invoice_lines set unit_price_cents = 1 where invoice_id = '10000000-0000-0000-0000-000000000001' $q$, 'cannot be changed');
select pg_temp.expect_error($q$ update invoices set notes = 'x' where id = '10000000-0000-0000-0000-000000000001' $q$, 'cannot be changed');

-- Settings: only admins; VAT needs a VAT number
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
do $$ declare n int; begin
  update practice_settings set vat_registered = true, vat_no = '4000000000';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'reception cannot change practice settings');
end $$;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ update practice_settings set vat_registered = true $q$, 'vat_needs_number');
update practice_settings set vat_registered = true, vat_no = '4000000000', practice_no = '0123456';

-- Medical aid invoice with VAT
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
insert into invoices (id, patient_id, bill_to, membership_id) values
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'medical_aid', 'b0000000-0000-0000-0000-000000000001');
insert into invoice_lines (id, invoice_id, description, tariff_code, unit_price_cents) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'GP consultation', '0190', 52000);
select pg_temp.ok((select (vat_rate_bp, subtotal_cents, vat_cents, total_cents) = (1500, 52000::bigint, 7800::bigint, 59800::bigint) from invoices where id = '10000000-0000-0000-0000-000000000002'),
                  'VAT-registered: R520.00 + 15% VAT R78.00 = R598.00');
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000002') $q$, 'ICD-10');
update invoice_lines set icd10_codes = '{J06.9}' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.ok((select number = 'INV-0002' and membership_snapshot ->> 'scheme_name' = 'Discovery Health' and seller_snapshot ->> 'vat_no' = '4000000000'
                   from issue_invoice('10000000-0000-0000-0000-000000000002')),
                  'INV-0002 issued with the scheme and VAT number captured');

-- Claims and payments
select pg_temp.expect_error($q$ insert into claims (invoice_id, membership_id, claimed_cents) values ('10000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001', 100) $q$, 'issued invoices');
insert into claims (id, invoice_id, membership_id, claimed_cents, scheme_reference) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 59800, 'DH-778899');
select pg_temp.expect_error($q$ update claims set status = 'rejected' where id = '30000000-0000-0000-0000-000000000001' $q$, 'rejection_needs_reason');
update claims set status = 'part_paid' where id = '30000000-0000-0000-0000-000000000001';
select pg_temp.expect_error($q$ insert into payments (invoice_id, payer, claim_id, amount_cents) values ('10000000-0000-0000-0000-000000000001', 'medical_aid', '30000000-0000-0000-0000-000000000001', 100) $q$, 'different invoice');
insert into payments (invoice_id, payer, claim_id, amount_cents, method, reference) values
  ('10000000-0000-0000-0000-000000000002', 'medical_aid', '30000000-0000-0000-0000-000000000001', 45000, 'eft', 'DH remittance');
select pg_temp.ok((select (paid_cents, scheme_paid_cents, balance_cents) = (45000::bigint, 45000::bigint, 14800::bigint)
                   from invoice_balances where id = '10000000-0000-0000-0000-000000000002'),
                  'scheme paid R450.00; patient owes the R148.00 shortfall');
insert into payments (invoice_id, payer, amount_cents, method) values ('10000000-0000-0000-0000-000000000002', 'patient', 14800, 'card');
select pg_temp.expect_error($q$ select void_invoice('10000000-0000-0000-0000-000000000002', 'mistake') $q$, 'payments recorded');

-- Voiding INV-0001 (no payments, no claims)
select pg_temp.expect_error($q$ select void_invoice('10000000-0000-0000-0000-000000000001', ' ') $q$, 'reason is required');
select pg_temp.ok((select status = 'void' and number = 'INV-0001' from void_invoice('10000000-0000-0000-0000-000000000001', 'Billed to the wrong patient')),
                  'INV-0001 voided, keeps its number');

-- Drafts can be deleted with their lines
insert into invoices (id, patient_id) values ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000002');
insert into invoice_lines (invoice_id, description, unit_price_cents) values ('10000000-0000-0000-0000-000000000003', 'temp', 100);
delete from invoices where id = '10000000-0000-0000-0000-000000000003';
select pg_temp.ok(not exists (select 1 from invoice_lines where invoice_id = '10000000-0000-0000-0000-000000000003'), 'draft deleted with its lines');

-- Expenses: soft delete only
insert into expenses (id, amount_cents, vat_cents, category, supplier) values
  ('f0000000-0000-0000-0000-000000000001', 115000, 15000, 'medical_supplies', 'Medical Wholesaler'),
  ('f0000000-0000-0000-0000-000000000002', 5000, 0, 'bank_charges', 'Bank');
select pg_temp.expect_error($q$ delete from expenses where id = 'f0000000-0000-0000-0000-000000000002' $q$, 'permission denied');
update expenses set deleted_at = now() where id = 'f0000000-0000-0000-0000-000000000002';
select pg_temp.ok((select count(*) filter (where kind = 'income') = 2 and count(*) filter (where kind = 'expense') = 1 from ledger),
                  'ledger: two payments in, one expense out (soft-deleted one left out)');

-- Appointments
insert into appointments (caller_name, caller_phone, starts_at, source) values ('New caller', '083 000 0000', now() + interval '1 day', 'whatsapp');
select pg_temp.expect_error($q$ insert into appointments (starts_at) values (now()) $q$, 'who_is_coming');

-- ===== Staff rules: nobody changes their own access =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ update staff set role = 'clinician' where user_id = '00000000-0000-0000-0000-00000000000f' $q$, 'own access');
update staff set display_name = 'Developer (setup)' where user_id = '00000000-0000-0000-0000-00000000000f';
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
do $$ declare n int; begin
  update staff set is_admin = true where user_id = '00000000-0000-0000-0000-00000000000e';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'non-admins cannot change staff');
end $$;

-- ===== Logs =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok((select count(*) from audit_log) > 10 and not exists (select 1 from audit_log where clinical),
                  'non-clinical admin reads the change log, but no clinical entries');
select pg_temp.ok((select count(*) from access_log) >= 4, 'access log records who looked at clinical information');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(exists (select 1 from audit_log where clinical and table_name = 'clinical_notes'), 'clinician admin sees clinical change entries');
select pg_temp.ok(exists (select 1 from access_log where action = 'open_document' and detail = 'Lipogram'), 'opening a document is logged');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from audit_log) = 0 and (select count(*) from access_log) = 0, 'reception cannot read the logs');
select pg_temp.expect_error($q$ select * from counters $q$, 'permission denied');

-- ===== Phase 1: search, staff management, prefix locks =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from patients where search_text like '%thandi%' and search_text like '%0820000001%') = 1,
                  'search finds a patient by first name and phone digits');
select pg_temp.ok((select count(*) from patients where search_text like '%oc-00002%') = 1, 'search finds a patient by file number');
update patients set alt_phone = '+27 83 555 1234' where id = 'a0000000-0000-0000-0000-000000000002';
select pg_temp.ok((select count(*) from patients where search_text like '%083555%') = 1, 'a number saved as +27 83 ... is found by 083 ...');
select pg_temp.expect_error($q$ select add_staff('sister@example.com', 'Sr Dube', 'clinician') $q$, 'only an admin');
select pg_temp.ok((select bool_and(email is null) from staff_list()), 'non-admins see the staff list without emails');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ select add_staff('nobody@example.com', 'Nobody', 'reception') $q$, 'no login');
select pg_temp.expect_error($q$ select add_staff('sister@example.com', '  ', 'clinician') $q$, 'name');
select pg_temp.ok((select role = 'clinician' from add_staff(' SISTER@example.com ', 'Sr Dube', 'clinician')), 'admin adds staff by login email (any case)');
select pg_temp.expect_error($q$ select add_staff('sister@example.com', 'Sr Dube', 'clinician') $q$, 'already on the staff list');
select pg_temp.ok((select count(*) filter (where email is not null) = 5 and count(*) filter (where is_me) = 1 from staff_list()),
                  'admins see emails; the list marks who you are');
select pg_temp.ok((select file_prefix_locked and invoice_prefix_locked from prefixes_locked()), 'prefixes report as locked once used');
select pg_temp.expect_error($q$ update practice_settings set file_prefix = 'VIT-' $q$, 'file number prefix is locked');
select pg_temp.expect_error($q$ update practice_settings set invoice_prefix = 'OC-INV-' $q$, 'invoice prefix is locked');
update practice_settings set practice_no = '0123456';

-- ===== Phase 3: billing support =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok(visit_billing_codes('e0000000-0000-0000-0000-000000000001') = '{I10}', 'reception gets the visit''s ICD-10 codes (not the notes)');
select pg_temp.expect_error($q$ insert into billing_items (description, tariff_code, unit_price_cents) values ('GP consultation', '0190', 52000) $q$, 'row-level security');
select pg_temp.expect_error($q$ select import_icd10_codes('[{"code":"I10","description":"x"}]'::jsonb, true) $q$, 'only an admin');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
insert into billing_items (description, tariff_code, unit_price_cents) values ('GP consultation', '0190', 52000);
select pg_temp.ok(import_icd10_codes($j$[
  {"code":"I10","description":"Essential (primary) hypertension"},
  {"code":"J06.9","description":"Acute upper respiratory infection, unspecified"},
  {"code":"J06","description":"Acute upper respiratory infections of multiple and unspecified sites","valid_clinical":false},
  {"code":"Z37.0","description":"Single live birth","valid_primary":false},
  {"code":" ","description":"blank rows are skipped"}
]$j$::jsonb, true, 'test MIT') = 4, 'admin imports the ICD-10 list (blank rows skipped)');
select pg_temp.ok((select icd10_source = 'test MIT' and icd10_imported_at is not null from practice_settings), 'import date and source recorded');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from billing_items) = 1, 'staff read the price list');
insert into invoices (id, patient_id, bill_to, membership_id) values
  ('10000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', 'medical_aid', 'b0000000-0000-0000-0000-000000000001');
insert into invoice_lines (id, invoice_id, description, tariff_code, icd10_codes, unit_price_cents) values
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000004', 'GP consultation', '0190', '{J06}', 52000);
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000004') $q$, 'more specific');
update invoice_lines set icd10_codes = '{Z37.0}' where id = '20000000-0000-0000-0000-000000000004';
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000004') $q$, 'first code');
update invoice_lines set icd10_codes = '{X99.9}' where id = '20000000-0000-0000-0000-000000000004';
select pg_temp.ok(cardinality(invoice_code_problems('10000000-0000-0000-0000-000000000004')) = 1, 'the app can list code problems before issuing');
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000004') $q$, 'isn''t in the ICD-10 list');
update invoice_lines set icd10_codes = '{J06.9,Z37.0}' where id = '20000000-0000-0000-0000-000000000004';
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
update practice_settings set practice_no = null;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000004') $q$, 'practice number');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
update practice_settings set practice_no = '0123456';
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select number = 'INV-0003' from issue_invoice('10000000-0000-0000-0000-000000000004')),
                  'valid codes (a non-primary code may come second): issued as INV-0003, no gaps from the refusals');

-- ===== Phase 4: backups =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($q$ select backup_restricted_data() $q$, 'only an admin');
select pg_temp.expect_error($q$ select record_backup() $q$, 'only an admin');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok((select (r ->> 'includes_clinical')::boolean = false and jsonb_array_length(r -> 'documents') = 1
                          and r -> 'clinical_notes' = 'null'::jsonb and r -> 'patient_clinical' = 'null'::jsonb
                   from (select backup_restricted_data() r) x),
                  'a non-clinical admin''s backup has only administrative documents, no clinical records');
select pg_temp.ok(not exists (select 1 from access_log where action = 'export_clinical'), 'nothing clinical exported, nothing logged');
select record_backup();
select pg_temp.ok((select last_backup_at is not null from practice_settings), 'backup date recorded');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select (r ->> 'includes_clinical')::boolean and jsonb_array_length(r -> 'documents') = 2
                          and jsonb_array_length(r -> 'clinical_notes') = 2 and jsonb_array_length(r -> 'patient_clinical') = 1
                   from (select backup_restricted_data() r) x),
                  'the doctor''s backup includes signed notes, the clinical summary and every document');
select pg_temp.ok(exists (select 1 from access_log where action = 'export_clinical' and patient_id is null and detail like 'Backup with clinical records of 1 patients'),
                  'a backup with clinical records is logged');

-- ===== Phase 5: diary =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select diary_start = '09:00' and diary_end = '17:00' and slot_minutes = 60 from practice_settings), 'diary hours default to 09:00–17:00, one-hour slots (as on the website)');
insert into appointments (id, caller_name, caller_phone, starts_at, source) values
  ('40000000-0000-0000-0000-000000000001', 'New caller', '083 000 0001', now() + interval '1 hour', 'whatsapp');
select pg_temp.expect_error($q$ select check_in_appointment('40000000-0000-0000-0000-000000000001') $q$, 'Register New caller as a patient first');
update appointments set patient_id = 'a0000000-0000-0000-0000-000000000003' where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.ok((select status = 'arrived' and encounter_id is not null from check_in_appointment('40000000-0000-0000-0000-000000000001')),
                  'checking in starts a visit and links it');
select pg_temp.ok(exists (select 1 from encounters e join appointments a on a.encounter_id = e.id
                          where a.id = '40000000-0000-0000-0000-000000000001' and e.patient_id = 'a0000000-0000-0000-0000-000000000003'),
                  'the visit is for the booked patient');
select pg_temp.expect_error($q$ select check_in_appointment('40000000-0000-0000-0000-000000000001') $q$, 'already marked as arrived');
select pg_temp.expect_error($q$ delete from appointments where id = '40000000-0000-0000-0000-000000000001' $q$, 'are kept');
insert into appointments (id, patient_id, starts_at) values ('40000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', now() + interval '2 days');
delete from appointments where id = '40000000-0000-0000-0000-000000000002';
select pg_temp.ok(not exists (select 1 from appointments where id = '40000000-0000-0000-0000-000000000002'), 'a future booking made by mistake can be deleted');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ update practice_settings set diary_end = '07:00' $q$, 'diary_hours');

-- ===== The authenticator step is a setting =====
reset role;
update public.practice_settings set require_mfa = false;
set role authenticated;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c', 'aal1');
select pg_temp.ok((select mfa_ok from whoami()) and (select count(*) from patients) > 0, 'with the setting off, staff get in without the authenticator step');
do $$ declare n int; begin
  update practice_settings set require_mfa = true;
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'reception cannot turn the authenticator setting on or off');
end $$;
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000ff', 'aal1');
select pg_temp.ok((select count(*) from patients) = 0, 'with the setting off, a stranger still sees nothing');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f', 'aal1');
update practice_settings set require_mfa = true;
select pg_temp.ok((select count(*) from patients) = 0 and not (select mfa_ok from whoami()), 'an admin turns it back on, and the step is required again at once');
reset role;
update public.practice_settings set require_mfa = true;
set role authenticated;

-- ===== Physio phase 1: treatment plans and progress =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($q$ select save_plan(null, 'a0000000-0000-0000-0000-000000000001', 'Low back pain', '{M54.5}', null, 6, current_date) $q$, 'clinicians only');
select pg_temp.expect_error($q$ select * from treatment_plans $q$, 'permission denied');
select pg_temp.expect_error($q$ select * from outcome_measures $q$, 'permission denied');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
create temp table t_plan (id uuid);
grant all on t_plan to authenticated;
insert into t_plan select id from save_plan(null, 'a0000000-0000-0000-0000-000000000001', 'Mechanical low back pain', '{M54.5}',
  'Walk 30 min pain-free; back to gym', 6, current_date - 7);
select pg_temp.expect_error($q$ select save_plan(null, 'a0000000-0000-0000-0000-000000000001', '  ', '{}', null, null, null) $q$, 'condition');
select pg_temp.expect_error($q$ select save_plan(null, 'a0000000-0000-0000-0000-000000000001', 'x', '{}', null, 0, null) $q$, 'planned_sessions');
select pg_temp.ok((select (p -> 'plans' -> 0 ->> 'sessions_done')::int = 1 and p -> 'plans' -> 0 ->> 'status' = 'active'
                   from (select patient_clinical_record('a0000000-0000-0000-0000-000000000001') p) x),
                  'a plan counts the visits since it started (1 so far)');

select pg_temp.ok(add_measures('a0000000-0000-0000-0000-000000000001', (select id from t_plan), current_date - 7,
  '[{"kind":"pain","label":"Pain","value":7,"scale_max":10,"unit":"/10"},
    {"kind":"rom","label":"Lumbar flexion","value":40,"unit":"°"},
    {"kind":"function","label":"ODI","value":42,"scale_max":100,"unit":"%"}]') = 3, 'three scores recorded in one go');
select add_measures('a0000000-0000-0000-0000-000000000001', (select id from t_plan), current_date, '[{"kind":"pain","label":"Pain","value":3,"scale_max":10,"unit":"/10"}]');
select pg_temp.expect_error($q$ select add_measures('a0000000-0000-0000-0000-000000000001', null, current_date, '[{"kind":"pain","label":"Pain","value":11,"scale_max":10,"unit":"/10"}]') $q$, 'pain_is_0_to_10');
select pg_temp.expect_error($q$ select add_measures('a0000000-0000-0000-0000-000000000001', null, current_date, '[{"kind":"rom","label":"Knee flexion","value":400,"unit":"°"}]') $q$, 'rom_in_degrees');
select pg_temp.expect_error($q$ select add_measures('a0000000-0000-0000-0000-000000000001', null, current_date, '[{"kind":"function","label":"LEFS","value":90,"scale_max":80}]') $q$, 'score_within_scale');
select pg_temp.expect_error($q$ select add_measures('a0000000-0000-0000-0000-000000000001', null, current_date + 1, '[{"kind":"pain","label":"Pain","value":1,"scale_max":10,"unit":"/10"}]') $q$, 'future');
select pg_temp.expect_error($q$ select add_measures('a0000000-0000-0000-0000-000000000001', null, current_date, '[]') $q$, 'at least one');
select pg_temp.expect_error(format($q$ select add_measures('a0000000-0000-0000-0000-000000000002', %L, current_date, '[{"kind":"pain","label":"Pain","value":1,"scale_max":10,"unit":"/10"}]') $q$, (select id from t_plan)), 'different patient');
select pg_temp.ok((select jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'measures')) = 4, 'scores come back with the record');

-- Only the recorder removes a score; the nurse can read but not remove it
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok((select jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'plans')) = 1, 'another clinician sees the plan');
select pg_temp.expect_error($q$ select delete_measure((select id from (select (jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'measures') ->> 'id')::uuid id) x limit 1)) $q$, 'Only the person who recorded');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select delete_measure((select id from (select (jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'measures') ->> 'id')::uuid id) x limit 1));
select pg_temp.ok((select jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'measures')) = 3, 'the recorder removed a mistyped score');

-- Ending a plan freezes it until it's reopened
select pg_temp.expect_error(format($q$ select set_plan_status(%L, 'discharged', null, current_date - 30) $q$, (select id from t_plan)), 'before it started');
select pg_temp.ok((select status = 'discharged' and ended_on = current_date and outcome_summary = 'Goals met'
                   from set_plan_status((select id from t_plan), 'discharged', 'Goals met')), 'discharging records the date and how it went');
select pg_temp.expect_error(format($q$ select save_plan(%L, 'a0000000-0000-0000-0000-000000000001', 'changed', '{}', null, null, null) $q$, (select id from t_plan)), 'Reopen it');
select pg_temp.ok((select status = 'active' and ended_on is null from set_plan_status((select id from t_plan), 'active')), 'a plan can be reopened');
select save_plan((select id from t_plan), 'a0000000-0000-0000-0000-000000000001', 'Mechanical low back pain, improving', '{M54.5}', null, 8, null);
select pg_temp.ok(exists (select 1 from audit_log where clinical and table_name = 'treatment_plans')
                  and exists (select 1 from audit_log where clinical and table_name = 'outcome_measures' and action = 'DELETE'),
                  'plan and score changes are in the change log, flagged clinical');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok(not exists (select 1 from audit_log where table_name in ('treatment_plans', 'outcome_measures')), 'a non-clinical admin cannot see plan or score changes');
select pg_temp.ok((select r -> 'treatment_plans' = 'null'::jsonb and r -> 'outcome_measures' = 'null'::jsonb from (select backup_restricted_data() r) x),
                  'a non-clinical admin''s backup has no plans or scores');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select jsonb_array_length(r -> 'treatment_plans') = 1 and jsonb_array_length(r -> 'outcome_measures') = 3 from (select backup_restricted_data() r) x),
                  'the physio''s backup includes plans and scores');

-- ===== Physio phase 2: exercise library and home programmes =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from exercises) = 0, 'reception sees no exercise library');
select pg_temp.expect_error($q$ insert into exercises (name) values ('Bridge') $q$, 'row-level security');
select pg_temp.expect_error($q$ select save_programme(null, 'a0000000-0000-0000-0000-000000000001', null, 'Knee', null, '[{"name":"x"}]') $q$, 'clinicians only');
select pg_temp.expect_error($q$ select * from home_programmes $q$, 'permission denied');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
insert into exercises (id, name, body_area, instructions, default_sets, default_reps, image_path) values
  ('b1000000-0000-0000-0000-000000000001', 'Glute bridge', 'hip', 'Lie on your back, knees bent. Lift your hips.', 3, 10, 'b1000000-0000-0000-0000-000000000001.jpg'),
  ('b1000000-0000-0000-0000-000000000002', 'Wall squat', 'knee', 'Back against the wall, slide down.', 3, null, null);
select pg_temp.expect_error($q$ insert into exercises (name) values ('  glute BRIDGE') $q$, 'exercises_name_key');
select pg_temp.expect_error($q$ update exercises set image_path = '../x.jpg' where id = 'b1000000-0000-0000-0000-000000000002' $q$, 'image_path');
do $$ declare n int; begin
  delete from exercises where id = 'b1000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0 or n is null, 'exercises cannot be deleted, only retired');
exception when insufficient_privilege then
  perform pg_temp.ok(true, 'exercises cannot be deleted, only retired');
end $$;
update exercises set active = false where id = 'b1000000-0000-0000-0000-000000000002';

create temp table t_prog (id uuid);
grant all on t_prog to authenticated;
insert into t_prog select id from save_programme(null, 'a0000000-0000-0000-0000-000000000001', (select id from t_plan), 'Knee: week 6',
  'Ice after if sore',
  '[{"exercise_id":"b1000000-0000-0000-0000-000000000001","name":"Glute bridge","instructions":"Lie on your back.","image_path":"b1000000-0000-0000-0000-000000000001.jpg","sets":3,"reps":12,"frequency":"Once a day"},
    {"name":"Heel slides","instructions":"Slide the heel towards you.","sets":2,"reps":15,"hold_seconds":5}]');
select pg_temp.ok((select jsonb_array_length(p -> 'programmes' -> 0 -> 'items') = 2 and p -> 'programmes' -> 0 -> 'items' -> 1 ->> 'name' = 'Heel slides'
                   from (select patient_clinical_record('a0000000-0000-0000-0000-000000000001') p) x),
                  'the programme comes back with its exercises in order');
select pg_temp.expect_error($q$ select save_programme(null, 'a0000000-0000-0000-0000-000000000001', null, 'Empty', null, '[]') $q$, 'at least one exercise');
select pg_temp.expect_error($q$ select save_programme(null, 'a0000000-0000-0000-0000-000000000001', null, ' ', null, '[{"name":"x"}]') $q$, 'title');
select pg_temp.expect_error($q$ select save_programme(null, 'a0000000-0000-0000-0000-000000000001', null, 'x', null, '[{"name":"x","sets":50}]') $q$, 'sets');
select pg_temp.expect_error(format($q$ select save_programme(null, 'a0000000-0000-0000-0000-000000000002', %L, 'x', null, '[{"name":"x"}]') $q$, (select id from t_plan)), 'different patient');

-- Editing replaces the list; the change log keeps the old one
select save_programme((select id from t_prog), 'a0000000-0000-0000-0000-000000000001', null, 'Knee: week 7', null, '[{"name":"Heel slides","sets":3,"reps":15}]');
select pg_temp.ok((select jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'programmes' -> 0 -> 'items')) = 1, 'editing replaces the exercise list');
select pg_temp.ok(exists (select 1 from audit_log where clinical and table_name = 'home_programme_items' and action = 'DELETE'), 'the old list is in the change log, flagged clinical');

select pg_temp.ok((select record_programme_shared((select id from t_prog))) is not null, 'sharing is recorded');
select pg_temp.ok(exists (select 1 from access_log where action = 'share_programme' and patient_id = 'a0000000-0000-0000-0000-000000000001' and detail = 'Knee: week 7'),
                  'sharing a programme is in the access log');
select pg_temp.ok((select status = 'stopped' from set_programme_status((select id from t_prog), 'stopped')), 'a programme can be stopped');
select pg_temp.expect_error(format($q$ select save_programme(%L, 'a0000000-0000-0000-0000-000000000001', null, 'x', null, '[{"name":"x"}]') $q$, (select id from t_prog)), 'was stopped');
select pg_temp.expect_error(format($q$ select set_programme_status(%L, 'deleted') $q$, (select id from t_prog)), 'status_check');

-- Pictures: clinicians upload, nobody deletes; reception can't see them
insert into storage.objects (bucket_id, name) values ('exercise-images', 'b1000000-0000-0000-0000-000000000001.jpg');
select pg_temp.expect_error($q$ insert into storage.objects (bucket_id, name) values ('exercise-images', '../patient.jpg') $q$, 'row-level security');
do $$ declare n int; begin
  delete from storage.objects where bucket_id = 'exercise-images';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'exercise pictures cannot be deleted');
end $$;
select pg_temp.ok((select jsonb_array_length(r -> 'home_programmes') = 1 and jsonb_array_length(r -> 'home_programme_items') = 1 from (select backup_restricted_data() r) x),
                  'the physio''s backup includes programmes');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'exercise-images') = 0, 'reception cannot see exercise pictures');
select pg_temp.expect_error(format($q$ select record_programme_shared(%L) $q$, (select id from t_prog)), 'clinicians only');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok((select r -> 'home_programmes' = 'null'::jsonb from (select backup_restricted_data() r) x), 'a non-clinical admin''s backup has no programmes');

-- ===== Physio phase 3: referrers and report letters =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
insert into referrers (id, name, profession, practice, phone, email) values
  ('70000000-0000-0000-0000-000000000001', 'Dr A.H. Narotam', 'GP', 'Vitastar Medical Centre', '010 500 0323', 'info@example.com');
update patients set referrer_id = '70000000-0000-0000-0000-000000000001' where id = 'a0000000-0000-0000-0000-000000000001';
select pg_temp.ok((select referrer_id is not null from patients where id = 'a0000000-0000-0000-0000-000000000001'), 'reception records who referred a patient');
do $$ declare n int; begin
  delete from referrers;
  get diagnostics n = row_count;
  perform pg_temp.ok(false, 'referrers must not be deletable');
exception when insufficient_privilege then
  perform pg_temp.ok(true, 'referrers cannot be deleted, only retired');
end $$;
select pg_temp.expect_error($q$ select create_report_letter('a0000000-0000-0000-0000-000000000001', null, 'progress', null, current_date, '{"treatment":"x"}') $q$, 'clinicians only');
select pg_temp.expect_error($q$ select * from report_letters $q$, 'permission denied');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select referrer_id = '70000000-0000-0000-0000-000000000001'
                   from save_plan(null, 'a0000000-0000-0000-0000-000000000001', 'Neck pain', '{}', null, 4, current_date)),
                  'a new plan takes the patient''s referrer');
create temp table t_letter (id uuid);
grant all on t_letter to authenticated;
insert into t_letter select id from create_report_letter('a0000000-0000-0000-0000-000000000001', (select id from t_plan), 'discharge',
  '70000000-0000-0000-0000-000000000001', current_date,
  '{"treatment":"Manual therapy, core programme.","recommendations":"Continue home exercises.","progress":"  ","sneaky":"x"}');
select pg_temp.ok((select snapshot #>> '{referrer,name}' = 'Dr A.H. Narotam' and snapshot #>> '{plan,condition}' like 'Mechanical low back pain%'
                          and snapshot #>> '{author,name}' = 'Dr Test' and snapshot #>> '{patient,last_name}' is not null
                          and snapshot -> 'text' = '{"treatment":"Manual therapy, core programme.","recommendations":"Continue home exercises."}'::jsonb
                          and jsonb_array_length(snapshot -> 'scores') = 3
                          and (snapshot #>> '{plan,sessions_done}')::int >= 1
                   from (select (jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'letters') -> 'snapshot') snapshot) x), 'the letter freezes practice, physio, patient, referrer, plan, sessions, scores and only the known text fields');
select pg_temp.ok((select (s ->> 'last_value')::numeric = 3 and (s ->> 'first_on')::date <= (s ->> 'last_on')::date
                   from (select jsonb_array_elements(l -> 'snapshot' -> 'scores') s
                         from (select jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'letters') l) y) x
                   where s ->> 'kind' = 'pain'), 'scores show the first and latest value of each measure');
select pg_temp.ok(exists (select 1 from access_log where action = 'create_report' and detail = 'discharge report'), 'writing a letter is logged');
select pg_temp.ok((select record_letter_sent((select id from t_letter))) is not null, 'sending is recorded');
select pg_temp.ok(exists (select 1 from access_log where action = 'send_report'), 'sending a letter is logged');
select pg_temp.expect_error($q$ select create_report_letter('a0000000-0000-0000-0000-000000000001', null, 'progress', null, current_date, '{}') $q$, 'Write something');
select pg_temp.expect_error($q$ select create_report_letter('a0000000-0000-0000-0000-000000000001', null, 'referral', null, current_date, '{"treatment":"x"}') $q$, 'progress report or a discharge');
select pg_temp.expect_error($q$ select create_report_letter('a0000000-0000-0000-0000-000000000001', null, 'progress', null, current_date + 1, '{"treatment":"x"}') $q$, 'future');
select pg_temp.expect_error(format($q$ select create_report_letter('a0000000-0000-0000-0000-000000000002', %L, 'progress', null, current_date, '{}') $q$, (select id from t_plan)), 'different patient');
reset role;
select pg_temp.expect_error(format($q$ update report_letters set kind = 'progress' where id = %L $q$, (select id from t_letter)), 'cannot be changed');
select pg_temp.expect_error(format($q$ delete from report_letters where id = %L $q$, (select id from t_letter)), 'Letters are kept');
set role authenticated;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok((select r -> 'report_letters' = 'null'::jsonb from (select backup_restricted_data() r) x), 'a non-clinical admin''s backup has no letters');
select pg_temp.ok(not exists (select 1 from audit_log where table_name = 'report_letters'), 'a non-clinical admin cannot see letter changes');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select jsonb_array_length(r -> 'report_letters') = 1 from (select backup_restricted_data() r) x), 'the physio''s backup includes letters');

-- ===== Omnacare: a multidisciplinary team =====
reset role;
update public.staff set discipline = 'physiotherapy', job_title = 'Physiotherapist' where user_id = '00000000-0000-0000-0000-00000000000d';
update public.staff set discipline = 'speech_audiology', job_title = 'Speech Therapist & Audiologist' where user_id = '00000000-0000-0000-0000-00000000000e';
set role authenticated;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ update staff set discipline = 'astrology' where user_id = '00000000-0000-0000-0000-00000000000e' $q$, 'discipline');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select discipline = 'speech_audiology' and job_title like 'Speech%' from staff_list() where display_name = 'Nurse Test'), 'the staff list shows each person''s discipline');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
create temp table t_splan (id uuid);
grant all on t_splan to authenticated;
insert into t_splan select id from save_plan(null, 'a0000000-0000-0000-0000-000000000001', 'Dysphagia after stroke', '{R13}', 'Safe oral intake', 8, current_date);
select pg_temp.ok((select p ->> 'discipline' = 'speech_audiology' and p ->> 'author_name' = 'Nurse Test'
                   from (select jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'plans') p) x
                   where p ->> 'condition' = 'Dysphagia after stroke'), 'a new plan takes its author''s discipline, and names its author');
select pg_temp.ok((select bool_and(n ->> 'author_discipline' = 'physiotherapy')
                   from (select jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'notes') n) x
                   where n ->> 'author_name' = 'Dr Test'), 'the team sees each note''s author and discipline');
select pg_temp.ok((select (l -> 'snapshot' -> 'author' ->> 'job_title') = 'Speech Therapist & Audiologist' and (l -> 'snapshot' -> 'plan' ->> 'discipline') = 'speech_audiology'
                   from create_report_letter('a0000000-0000-0000-0000-000000000001', (select id from t_splan), 'progress', null, current_date, '{"progress":"Managing soft diet."}') x,
                        lateral (select to_jsonb(x) l) y), 'a letter prints the author''s job title and the plan''s discipline');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
update staff set discipline = 'occupational_therapy', job_title = 'Occupational Therapist' where display_name = 'Sr Dube';
select pg_temp.ok((select discipline = 'occupational_therapy' from staff_list() where display_name = 'Sr Dube'), 'an admin sets a clinician''s discipline');
select pg_temp.expect_error($q$ select add_staff('nobody@example.com', 'Nobody', 'clinician', false, null, 'speech_therapy', 'Speech Therapist') $q$, 'no login');

-- ===== Omnacare phase 1: case conferences and team actions =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($q$ select save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date, '{}', null, 'x', null, '[]') $q$, 'clinicians only');
select pg_temp.expect_error($q$ select * from case_conferences $q$, 'permission denied');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
create temp table t_conf (id uuid);
grant all on t_conf to authenticated;
insert into t_conf select id from save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date,
  array['00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e']::uuid[], 'Daughter (Mrs Ndlovu)',
  'Draft', null, '[{"description":"Draft action","discipline":"physiotherapy","assigned_to":"00000000-0000-0000-0000-00000000000d"}]');
select pg_temp.expect_error($q$ select save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date, array['00000000-0000-0000-0000-0000000000ff']::uuid[], null, 'x', null, '[]') $q$, 'staff members');
select pg_temp.expect_error($q$ select save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date + 1, '{}', null, 'x', null, '[]') $q$, 'future');

-- The nurse can't see or edit the doctor's draft
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok(jsonb_array_length(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'conferences') = 0, 'another clinician cannot see a draft case conference');
select pg_temp.expect_error(format($q$ select save_conference(%L, 'a0000000-0000-0000-0000-000000000001', current_date, '{}', null, 'hijack', null, '[]') $q$, (select id from t_conf)), 'Only the person');
select pg_temp.expect_error(format($q$ select finalise_conference(%L) $q$, (select id from t_conf)), 'Only the person');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select save_conference((select id from t_conf), 'a0000000-0000-0000-0000-000000000001', current_date,
  array['00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e']::uuid[], 'Daughter (Mrs Ndlovu)',
  'Swallow improving; walking 20 m with frame.', 'Continue both plans for 4 weeks.',
  '[{"description":"Progress to soft diet trial","discipline":"speech_audiology","assigned_to":"00000000-0000-0000-0000-00000000000e","due_on":"2030-01-01"},
    {"description":"Stair practice","discipline":"physiotherapy","assigned_to":"00000000-0000-0000-0000-00000000000d"},
    {"description":"   "}]');
select pg_temp.expect_error($q$ select set_action_done((select id from (select (jsonb_array_elements(jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'conferences') -> 'actions') ->> 'id')::uuid id) x limit 1), true) $q$, 'finalised yet');
select pg_temp.ok((select finalised_at is not null from finalise_conference((select id from t_conf))), 'the conference is finalised');
select pg_temp.expect_error(format($q$ select save_conference(%L, 'a0000000-0000-0000-0000-000000000001', current_date, '{}', null, 'changed', null, '[]') $q$, (select id from t_conf)), 'cannot be changed');
select pg_temp.expect_error(format($q$ select delete_draft_conference(%L) $q$, (select id from t_conf)), 'cannot be changed');
select pg_temp.expect_error($q$ select finalise_conference(id) from save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date, '{}', null, '  ', null, '[]') $q$, 'Write what was discussed');
select delete_draft_conference(id) from save_conference(null, 'a0000000-0000-0000-0000-000000000001', current_date, '{}', null, 'scratch', null, '[]');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok((select jsonb_array_length(c -> 'actions') = 2 and jsonb_array_length(c -> 'attendee_names') = 2 and c ->> 'author_name' = 'Dr Test'
                   from (select jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'conferences') c) x),
                  'the team sees the finalised conference, who attended, and its actions (blank ones dropped)');
select pg_temp.ok((select count(*) = 1 and bool_and(description = 'Progress to soft diet trial') from my_open_actions()), 'each clinician sees their own open actions');
select pg_temp.ok((select done_at is not null from set_action_done((select id from my_open_actions()), true)), 'an action is ticked off');
select pg_temp.ok(not exists (select 1 from my_open_actions()), 'done actions leave the list');
reset role;
select pg_temp.expect_error($q$ update case_actions set description = 'rewritten' $q$, 'only ticked off');
select pg_temp.expect_error($q$ delete from case_conferences $q$, 'cannot be changed');
set role authenticated;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_error($q$ select my_open_actions() $q$, 'clinicians only');
select pg_temp.ok((select r -> 'case_conferences' = 'null'::jsonb from (select backup_restricted_data() r) x), 'a non-clinical admin''s backup has no case conferences');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok(exists (select 1 from access_log where action = 'view_actions'), 'looking at open actions is logged');
select pg_temp.ok((select jsonb_array_length(r -> 'case_conferences') = 1 and jsonb_array_length(r -> 'case_actions') = 2 from (select backup_restricted_data() r) x),
                  'the clinical director''s backup includes conferences and actions');

-- ===== Supabase refuses DELETE or UPDATE without WHERE (safeupdate), even inside functions =====
select pg_temp.ok(not exists (
  select 1 from pg_proc
  where pronamespace = 'public'::regnamespace
    and (prosrc ~* '\mdelete\s+from\s+[a-z0-9_.]+\s*;' or prosrc ~* '\mupdate\s+[a-z0-9_.]+\s+set\s+[^;]*?;' and prosrc !~* '\mupdate\s+[a-z0-9_.]+\s+set\s+[^;]*\mwhere\M[^;]*;')),
  'no database function deletes or updates without a WHERE clause (Supabase would refuse it)');

-- ===== Omnacare phase 2: visit addresses on bookings =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
insert into appointments (id, patient_id, starts_at, kind, visit_address) values
  ('40000000-0000-0000-0000-000000000009', 'a0000000-0000-0000-0000-000000000001', now() + interval '3 days', 'home_visit', 'Sunrise Care Home, room 12, Benoni');
select pg_temp.ok((select visit_address = 'Sunrise Care Home, room 12, Benoni' from appointments where id = '40000000-0000-0000-0000-000000000009'), 'reception records where a home visit happens');
select pg_temp.expect_error($q$ update appointments set visit_address = '   ' where id = '40000000-0000-0000-0000-000000000009' $q$, 'visit_address');
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok((select count(*) from appointments) = 0, 'a stranger sees no bookings or addresses');

-- ===== Omnacare phase 3: funders, authorisations and funder reports =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
insert into funders (id, name, kind, contact_person, email) values
  ('f1000000-0000-0000-0000-000000000001', 'Discovery Health case management', 'case_manager', 'Ms Pillay', 'cm@example.com');
select pg_temp.expect_error($q$ insert into funders (name) values ('  discovery health CASE management') $q$, 'funders_name_key');
insert into authorisations (id, patient_id, funder_id, reference, discipline, sessions_authorised, sessions_used_before, valid_from, valid_to, case_manager_name) values
  ('f2000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'AUTH-123', 'physiotherapy', 3, 1, current_date - 30, current_date + 30, 'Ms Pillay'),
  ('f2000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'AUTH-124', 'speech_therapy', 10, 0, current_date - 30, current_date + 30, null),
  ('f2000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'AUTH-099', 'occupational_therapy', 6, 0, current_date - 90, current_date - 31, null);
select pg_temp.ok((select sessions_used = 2 and sessions_left = 1 and status = 'running_low' from authorisation_usage('a0000000-0000-0000-0000-000000000001') where reference = 'AUTH-123'),
                  'sessions used count earlier ones plus visits by a physio in the dates (1 + 1), and warn when running low');
select pg_temp.ok((select status = 'active' and sessions_used = 0 from authorisation_usage('a0000000-0000-0000-0000-000000000001') where reference = 'AUTH-124'), 'a speech authorisation is not used up by physio visits');
select pg_temp.ok((select status = 'expired' from authorisation_usage('a0000000-0000-0000-0000-000000000001') where reference = 'AUTH-099'), 'an old authorisation shows as expired');
select pg_temp.ok(public.discipline_covers('audiology', 'speech_audiology') and not public.discipline_covers('physiotherapy', 'speech_audiology'), 'a speech therapist & audiologist counts for either');
select pg_temp.expect_error($q$ update authorisations set cancelled_at = now() where id = 'f2000000-0000-0000-0000-000000000003' $q$, 'cancel_needs_reason');
update authorisations set cancelled_at = now(), cancel_reason = 'Captured twice' where id = 'f2000000-0000-0000-0000-000000000003';
select pg_temp.ok((select status = 'cancelled' from authorisation_usage('a0000000-0000-0000-0000-000000000001') where reference = 'AUTH-099'), 'an authorisation is cancelled with a reason');
select pg_temp.expect_error($q$ delete from authorisations where id = 'f2000000-0000-0000-0000-000000000003' $q$, 'permission denied');
select pg_temp.expect_error($q$ select create_funder_report('a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date - 30, current_date, '{}') $q$, 'clinicians only');

select pg_temp.sign_in('00000000-0000-0000-0000-00000000000d');
create temp table t_fr (id uuid);
grant all on t_fr to authenticated;
insert into t_fr select id from create_funder_report('a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date - 30, current_date,
  '{"summary":"Good progress at home.","recommendations":"Continue 4 more weeks.",
    "disciplines":{"physiotherapy":{"progress":"Walking 50 m with a frame.","request_sessions":6},"speech_therapy":{"progress":"  "},"occupational_therapy":{"request_sessions":""}}}');
select pg_temp.ok((select (r -> 'snapshot' -> 'funder' ->> 'name') = 'Discovery Health case management'
                          and jsonb_array_length(r -> 'snapshot' -> 'authorisations') = 2
                          and (r -> 'snapshot' -> 'authorisations' -> 0 ->> 'sessions_used')::int = 2
                          and jsonb_array_length(r -> 'snapshot' -> 'plans') >= 2
                          and r -> 'snapshot' -> 'text' -> 'disciplines' = '{"physiotherapy":{"progress":"Walking 50 m with a frame.","request_sessions":6}}'::jsonb
                          and (r -> 'snapshot' -> 'author' ->> 'name') = 'Dr Test'
                   from (select jsonb_array_elements(patient_clinical_record('a0000000-0000-0000-0000-000000000001') -> 'funder_reports') r) w),
                  'the report freezes the funder, authorisations with usage, each discipline''s plans and only the filled-in text');
select pg_temp.expect_error($q$ select create_funder_report('a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date, current_date + 1, '{}') $q$, 'still to come');
select pg_temp.expect_error($q$ select create_funder_report('a0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date, current_date - 1, '{}') $q$, 'Choose the period');
select pg_temp.ok((select record_funder_report_sent((select id from t_fr))) is not null, 'sending is recorded');
select pg_temp.ok(exists (select 1 from access_log where action = 'create_funder_report') and exists (select 1 from access_log where action = 'send_funder_report'), 'writing and sending a funder report are logged');
reset role;
select pg_temp.expect_error(format($q$ update funder_reports set period_to = current_date - 1 where id = %L $q$, (select id from t_fr)), 'cannot be changed');
select pg_temp.expect_error(format($q$ delete from funder_reports where id = %L $q$, (select id from t_fr)), 'are kept');
set role authenticated;
select pg_temp.ok((select jsonb_array_length(r -> 'funder_reports') = 1 from (select backup_restricted_data() r) x), 'the clinical director''s backup includes funder reports');
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok((select r -> 'funder_reports' = 'null'::jsonb from (select backup_restricted_data() r) x), 'a non-clinical admin''s backup has no funder reports');
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok(not exists (select 1 from authorisation_usage(null)) and (select count(*) from funders) = 0, 'a stranger sees no funders or authorisations');

-- ===== Omnacare phase 4: the patient master =====
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select not use_accounting from practice_settings), 'Omnacare starts with the accounting screens switched off');
insert into patients (first_name, last_name, phone, file_no, town, payment_type, cash_rate_cents) values ('Raju', 'Sheet', '083 100 2000', ' rb-001 ', 'Boksburg', 'cash', 65000);
select pg_temp.ok((select file_no = 'RB-001' and town = 'Boksburg' and payment_type = 'cash' and cash_rate_cents = 65000 from patients where last_name = 'Sheet'),
                  'a file number can be typed in at registration, with town, payment type and cash rate');
select pg_temp.expect_error($q$ insert into patients (first_name, last_name, file_no) values ('X', 'Y', 'RB-001') $q$, 'already used');
select pg_temp.expect_error($q$ insert into patients (first_name, last_name, payment_type) values ('X', 'Y', 'bitcoin') $q$, 'payment_type');
reset role;
create temp table next_no as select public.pad_number(file_prefix, (select last_value + 1 from counters where name = 'patient_file'), 5) as n from practice_settings;
grant select on next_no to authenticated;
set role authenticated;
insert into patients (first_name, last_name, file_no) select 'Typed', 'Ahead', n from next_no;
insert into patients (first_name, last_name) values ('Auto', 'After');
select pg_temp.ok((select file_no <> (select n from next_no) from patients where last_name = 'After'), 'automatic numbers skip a number someone typed in');
select pg_temp.expect_error($q$ update patients set file_no = 'RB-002' where last_name = 'Sheet' $q$, 'cannot be changed');

-- A cash case: occupational therapy with sessions allocated and done before the system
create temp table t_case (id uuid);
grant all on t_case to authenticated;
insert into t_case select save_case(null, (select id from patients where last_name = 'Sheet'),
  '{"discipline": "occupational_therapy", "therapist_id": "00000000-0000-0000-0000-00000000000e", "start_date": "2026-01-10",
    "session_minutes": 45, "sessions_per_week": 2, "diagnosis": "CVA, left hemiparesis", "icd10_codes": ["I69.4"],
    "sessions_allocated": 10, "sessions_previous": 3, "commission": true, "action_note": "Chase consent form"}'::jsonb);
select pg_temp.ok((select sessions_allocated = 10 and sessions_previous = 3 and sessions_current = 0 and sessions_total = 3 and sessions_balance = 7
                          and pct_complete = 0 and commission and therapist_name = 'Nurse Test' and assessment_invoice = 'pending' and town = 'Boksburg'
                   from case_overview() where id = (select id from t_case)),
                  'a case shows sessions allocated, done before, done here, total and balance');
select save_case((select id from t_case), (select id from patients where last_name = 'Sheet'),
  '{"discipline": "occupational_therapy", "therapist_id": "00000000-0000-0000-0000-00000000000e", "start_date": "2026-01-10",
    "sessions_allocated": 10, "sessions_previous": 3, "consent_on": "2026-01-10", "sos_on": "2026-01-12", "fa_on": "2026-01-15",
    "assessment_invoice": "invoiced"}'::jsonb);
select pg_temp.ok((select steps_done = 3 and pct_complete = 37 and assessment_invoice = 'invoiced' and action_note is null from case_overview() where id = (select id from t_case)),
                  'the status checklist counts its dates (3 of 8 = 37%)');
select pg_temp.expect_error($q$ select save_case(null, (select id from patients where last_name = 'Sheet'), '{"discipline": "occupational_therapy"}'::jsonb) $q$, 'already has an active occupational therapy case');
select pg_temp.ok(save_case(null, (select id from patients where last_name = 'Sheet'), '{"discipline": "speech_therapy"}'::jsonb) is not null, 'the same patient can have a case in another discipline');
select pg_temp.expect_error($q$ select save_case(null, (select id from patients where last_name = 'Sheet'), '{"discipline": "physiotherapy", "therapist_id": "00000000-0000-0000-0000-00000000000c"}'::jsonb) $q$, 'must be a clinician');
select pg_temp.expect_error($q$ select save_case(null, (select id from patients where last_name = 'Sheet'), '{"action_note": "x"}'::jsonb) $q$, 'Choose the discipline');
select pg_temp.expect_error($q$ select save_case(null, (select id from patients where last_name = 'Sheet'), '{"discipline": "physiotherapy", "action_note": "This note is far too long for the forty character box"}'::jsonb) $q$, 'action_note');

-- A medical aid case with a PMB authorisation, created in the same step
create temp table t_pmb (id uuid);
grant all on t_pmb to authenticated;
insert into t_pmb select save_case(null, 'a0000000-0000-0000-0000-000000000002',
  '{"discipline": "physiotherapy", "therapist_id": "00000000-0000-0000-0000-00000000000d"}'::jsonb,
  ('{"funder_id": "f1000000-0000-0000-0000-000000000001", "reference": "PMB-1", "valid_from": "' || (current_date - 10) || '", "valid_to": "' || (current_date + 80) || '",
     "sessions_authorised": 12, "sessions_used_before": 2}')::jsonb);
select pg_temp.ok((select auth_reference = 'PMB-1' and sessions_allocated = 12 and sessions_previous = 2 and sessions_total = 2 + sessions_current
                          and sessions_balance = 12 - sessions_total and auth_status is not null and funder_name like 'Discovery%'
                   from case_overview('a0000000-0000-0000-0000-000000000002') where id = (select id from t_pmb)),
                  'a PMB case uses its authorisation''s numbers and dates');
select pg_temp.ok(exists (select 1 from authorisation_usage('a0000000-0000-0000-0000-000000000002') where reference = 'PMB-1'), 'the authorisation also shows with the others (warnings, funder reports)');
select save_case((select id from t_pmb), 'a0000000-0000-0000-0000-000000000002', '{"discipline": "physiotherapy"}'::jsonb,
  ('{"funder_id": "f1000000-0000-0000-0000-000000000001", "reference": "PMB-1A", "valid_from": "' || (current_date - 10) || '", "valid_to": "' || (current_date + 80) || '", "sessions_authorised": 15}')::jsonb);
select pg_temp.ok((select count(*) = 1 and min(reference) = 'PMB-1A' and min(sessions_authorised) = 15 from authorisations where patient_id = 'a0000000-0000-0000-0000-000000000002' and reference like 'PMB-1%'),
                  'editing the case updates the same authorisation');
select pg_temp.expect_error($q$ delete from cases where true $q$, 'permission denied');
select pg_temp.ok(public.is_clinical_kind('clinical_info_sheet') and not public.is_clinical_kind('authorisation_letter') and not public.is_clinical_kind('ma_application'),
                  'clinical information sheets are clinical; authorisation letters and applications are administrative');
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok(not exists (select 1 from case_overview()) and (select count(*) from cases) = 0, 'a stranger sees no cases');
select pg_temp.expect_error($q$ select save_case(null, 'a0000000-0000-0000-0000-000000000002', '{"discipline": "physiotherapy"}'::jsonb) $q$, 'Not allowed');

-- ===== Deactivated staff lose access =====
reset role;
update public.staff set active = false where user_id = '00000000-0000-0000-0000-00000000000e';
set role authenticated;
select pg_temp.sign_in('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok((select count(*) from patients) = 0, 'deactivated staff see nothing');
select pg_temp.expect_error($q$ select patient_clinical_record('a0000000-0000-0000-0000-000000000001') $q$, 'clinicians only');

-- ===== Signed-in stranger (even with MFA) =====
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok((select count(*) from patients) + (select count(*) from invoices) + (select count(*) from medical_aid_memberships)
                  + (select count(*) from expenses) + (select count(*) from storage.objects) + (select count(*) from staff)
                  + (select count(*) from practice_settings) + (select count(*) from audit_log) + (select count(*) from access_log) = 0,
                  'stranger sees no rows anywhere');
select pg_temp.ok(not exists (select 1 from whoami()), 'whoami tells a stranger nothing');
select pg_temp.ok(not exists (select 1 from staff_list()) and not exists (select 1 from prefixes_locked()), 'staff list and prefix locks tell a stranger nothing');
select pg_temp.expect_error($q$ insert into patients (first_name, last_name) values ('x', 'y') $q$, 'row-level security');
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000002') $q$, 'Not allowed');
select pg_temp.expect_error($q$ select patient_documents('a0000000-0000-0000-0000-000000000001') $q$, 'Not allowed');
select pg_temp.expect_error($q$ select check_in_appointment('40000000-0000-0000-0000-000000000001') $q$, 'Not allowed');
select pg_temp.expect_error($q$ insert into storage.objects (bucket_id, name) values ('receipts', 'x.jpg') $q$, 'row-level security');

-- ===== Not signed in (anon) =====
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($q$ select count(*) from patients $q$, 'permission denied');
select pg_temp.expect_error($q$ select issue_invoice('10000000-0000-0000-0000-000000000002') $q$, 'permission denied');
select pg_temp.expect_error($q$ select whoami() $q$, 'permission denied');
reset role;
\echo ALL TESTS PASSED
