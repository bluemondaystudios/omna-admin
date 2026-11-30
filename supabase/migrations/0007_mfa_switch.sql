-- Omnacare Administrative: the authenticator-app step at sign-in becomes a setting (developer's decision).
-- Off by default for now. When an admin turns it on in Settings, everyone must link an authenticator app
-- and the database again refuses everything without the second step (aal2).

alter table public.practice_settings add column require_mfa boolean not null default false;

-- True when this session passed the second step, or when the practice doesn't require it.
-- Security definer so it can read the setting (policies call it for every row).
create or replace function public.mfa_ok()
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not coalesce((select require_mfa from public.practice_settings where id = 1), true);
$$;

revoke execute on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;
