-- Omnacare Administrative: for a database that has everything up to 0015 EXCEPT 0012 (team case notes).
-- Adds 0012 without undoing anything newer, then the 1.4.0 patient master (0016). All or nothing.
-- Paste into the SQL editor and press Run. Running it again changes nothing.

create extension if not exists http with schema extensions;

do $$
declare
  r extensions.http_response;
begin
  if to_regclass('public.case_conferences') is not null then
    raise notice 'Team case notes are already in: nothing changed. Use update-1.4.0.sql instead.';
    return;
  end if;
  if to_regclass('public.funder_reports') is null or to_regclass('public.cases') is not null then
    raise exception 'This database isn''t in the state this fix is for. Nothing was changed.';
  end if;
  r := extensions.http_get('https://raw.githubusercontent.com/bluemondaystudios/omna-admin/2ee216c5ac0e45c26c515d4847adb0744e380138/supabase/setup/catch-up-0012-and-0016.sql');
  if r.status <> 200 or r.content not like '%create table public.case_conferences%' or r.content not like '%create table public.cases%' then
    raise exception 'Could not download the update (status %). Nothing was changed.', r.status;
  end if;
  execute r.content;
end $$;

select to_regclass('public.case_conferences') is not null as team_notes,
       to_regclass('public.cases') is not null as patient_master,
       (select use_accounting from public.practice_settings) as accounting_on;
