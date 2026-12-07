-- Omnacare Administrative 1.4.0: update a database that's already set up (adds the patient master).
-- Downloads migration 0016 (pinned to one commit) and runs it, all or nothing.
-- Paste into the SQL editor and press Run. Running it again changes nothing.

create extension if not exists http with schema extensions;

do $$
declare
  r extensions.http_response;
begin
  if to_regclass('public.cases') is not null then
    raise notice 'Already up to date: nothing changed.';
    return;
  end if;
  r := extensions.http_get('https://raw.githubusercontent.com/bluemondaystudios/omna-admin/6bfbcf80d4406ef5555182868a11a1dcf2ec4679/supabase/migrations/0016_patient_master.sql');
  if r.status <> 200 or r.content not like '%create table public.cases%' then
    raise exception 'Could not download the update (status %). Nothing was changed.', r.status;
  end if;
  execute regexp_replace(r.content, '^(begin|commit);$', '', 'gn');
end $$;

select (select count(*) from public.cases) as cases, (select use_accounting from public.practice_settings) as accounting_on;
