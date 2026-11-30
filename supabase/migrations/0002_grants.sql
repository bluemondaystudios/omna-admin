-- Omnacare Administrative: table and function rights for signed-in users
--
-- Newer Supabase projects no longer open new tables to the API roles automatically.
-- These grants say WHICH operations a signed-in user may attempt; the Row Level Security
-- policies in 0001 still decide WHOSE rows (active staff with MFA only), and the triggers
-- decide what changes are allowed. Anonymous visitors (anon) get nothing at all.
-- Safe to run more than once.

grant usage on schema public to authenticated;

-- Start from nothing, whatever the project's defaults were, then grant exactly what's needed
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Helpers used by policies, triggers and the app
grant execute on function public.mfa_ok()                          to authenticated;
grant execute on function public.is_staff()                        to authenticated;
grant execute on function public.is_clinician()                    to authenticated;
grant execute on function public.is_admin()                        to authenticated;
grant execute on function public.whoami()                          to authenticated;
grant execute on function public.is_clinical_kind(public.document_kind) to authenticated;
grant execute on function public.patient_file_kind(text)           to authenticated;
grant execute on function public.apply_invoice_totals(uuid)        to authenticated;  -- runs from the invoice-line trigger

-- Actions
grant execute on function public.issue_invoice(uuid, date)         to authenticated;
grant execute on function public.void_invoice(uuid, text)          to authenticated;
grant execute on function public.patient_clinical_record(uuid)     to authenticated;
grant execute on function public.save_clinical_summary(uuid, text, text, text) to authenticated;
grant execute on function public.save_note(uuid, uuid, uuid, text, text[], uuid) to authenticated;
grant execute on function public.sign_note(uuid)                   to authenticated;
grant execute on function public.delete_draft_note(uuid)           to authenticated;
grant execute on function public.add_document(uuid, uuid, uuid, public.document_kind, text, date, text, text, bigint) to authenticated;
grant execute on function public.patient_documents(uuid)           to authenticated;
grant execute on function public.log_document_open(uuid)           to authenticated;

grant select, insert, update, delete on public.staff                   to authenticated;  -- writes: admins only (policy)
grant select, update                 on public.practice_settings       to authenticated;  -- update: admins only (policy)
grant select, insert, update         on public.schemes                 to authenticated;
grant select, insert, update         on public.patients                to authenticated;  -- no delete: archive instead
grant select, insert, update         on public.medical_aid_memberships to authenticated;  -- no delete: end-date instead
grant select, insert, update, delete on public.encounters              to authenticated;
grant select, insert, update, delete on public.appointments            to authenticated;
grant select, insert, update, delete on public.invoices                to authenticated;  -- delete: drafts only (policy)
grant select, insert, update, delete on public.invoice_lines           to authenticated;  -- changes: drafts only (trigger)
grant select, insert, update, delete on public.claims                  to authenticated;  -- issued invoices only (trigger)
grant select, insert, update, delete on public.payments                to authenticated;  -- issued invoices only (trigger)
grant select, insert, update         on public.expenses                to authenticated;  -- no delete: soft delete only
grant select                         on public.audit_log               to authenticated;  -- admins (policy); written by triggers
grant select                         on public.access_log              to authenticated;  -- admins (policy); written by functions
grant select                         on public.invoice_balances        to authenticated;
grant select                         on public.ledger                  to authenticated;

-- Deliberately no grants on: counters (only the numbering functions touch them), and
-- patient_clinical, clinical_notes and documents (read and written only through the logged functions above).
