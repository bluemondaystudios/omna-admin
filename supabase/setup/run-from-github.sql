-- Omnacare Administrative: set up a NEW Supabase database without pasting 1 700 lines (phones can't).
-- The database downloads supabase/setup/all-migrations.sql from GitHub and runs it, all or nothing.
-- The link is pinned to one commit, so exactly that reviewed version runs.
-- Paste this whole snippet into the SQL editor and press Run, once.

create extension if not exists http with schema extensions;

do $$
declare
  r extensions.http_response;
begin
  r := extensions.http_get('https://raw.githubusercontent.com/bluemondaystudios/omna-admin/eb9c219781a75c45124f82bbfdc874d479e798fa/supabase/setup/all-migrations.sql');
  if r.status <> 200 or r.content not like '%-- 0007_mfa_switch.sql%' then
    raise exception 'Could not download the setup file (status %). Nothing was changed.', r.status;
  end if;
  -- The file wraps itself in begin/commit; inside this block it is already one transaction
  execute regexp_replace(r.content, '^(begin|commit);$', '', 'gn');
end $$;

select count(*) as tables_created from information_schema.tables where table_schema = 'public';
