-- Omnacare Administrative, phase 1: patient search, staff management, prefix locks

-- ---------------------------------------------------------------------------
-- Patient search: one lower-case text column covering name, file number, ID/passport and phone digits.
-- The app splits what's typed into words and requires every word to appear (e.g. "thandi 082").
-- ---------------------------------------------------------------------------

alter table public.patients add column search_text text generated always as (
  lower(
    first_name || ' ' || last_name || ' ' || coalesce(preferred_name, '') || ' ' ||
    coalesce(file_no, '') || ' ' || coalesce(id_number, '') || ' ' || coalesce(passport_no, '') || ' ' ||
    -- phones as digits, with +27 written as 0 (so "+27 83 555 1234" is found by "083 555")
    regexp_replace(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), '^27(\d{9})$', '0\1') || ' ' ||
    regexp_replace(regexp_replace(coalesce(alt_phone, ''), '\D', '', 'g'), '^27(\d{9})$', '0\1')
  )
) stored;

-- ---------------------------------------------------------------------------
-- Staff: admins add people by the email of their (already created) login, and see emails in the staff list
-- ---------------------------------------------------------------------------

create or replace function public.add_staff(p_email text, p_display_name text, p_role public.staff_role, p_is_admin boolean default false, p_hpcsa_no text default null)
returns public.staff
language plpgsql security definer set search_path = public
as $$
declare
  v_user_id uuid;
  v_staff   public.staff;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can add staff';
  end if;
  if nullif(btrim(p_display_name), '') is null then
    raise exception 'Enter the person''s name';
  end if;
  select id into v_user_id from auth.users where lower(email) = lower(btrim(p_email));
  if v_user_id is null then
    raise exception 'There''s no login for % yet. Create it in Supabase (Authentication → Users) first, then add them here.', btrim(p_email);
  end if;
  if exists (select 1 from public.staff where user_id = v_user_id) then
    raise exception '% is already on the staff list', btrim(p_email);
  end if;
  insert into public.staff (user_id, display_name, role, is_admin, hpcsa_no)
  values (v_user_id, btrim(p_display_name), p_role, coalesce(p_is_admin, false), nullif(btrim(p_hpcsa_no), ''))
  returning * into v_staff;
  return v_staff;
end;
$$;

-- Staff list with sign-in emails (emails only for admins)
create or replace function public.staff_list()
returns table (user_id uuid, display_name text, role public.staff_role, is_admin boolean, hpcsa_no text, active boolean, email text, is_me boolean)
language sql stable security definer set search_path = public
as $$
  select s.user_id, s.display_name, s.role, s.is_admin, s.hpcsa_no, s.active,
         case when public.is_admin() then u.email end,
         s.user_id = auth.uid()
  from public.staff s join auth.users u on u.id = s.user_id
  where public.is_staff()
  order by s.active desc, s.display_name;
$$;

-- ---------------------------------------------------------------------------
-- Prefixes can't change once numbers have been given out, so numbering stays consistent
-- ---------------------------------------------------------------------------

create or replace function public.guard_prefixes()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.file_prefix is distinct from old.file_prefix
     and (select last_value from public.counters where name = 'patient_file') > 0 then
    raise exception 'The file number prefix is locked: patients already have file numbers';
  end if;
  if new.invoice_prefix is distinct from old.invoice_prefix
     and (select last_value from public.counters where name = 'invoice') > 0 then
    raise exception 'The invoice prefix is locked: invoices have already been issued';
  end if;
  if btrim(new.file_prefix) = '' or btrim(new.invoice_prefix) = '' then
    raise exception 'Prefixes can''t be empty';
  end if;
  return new;
end;
$$;
create trigger guard_prefixes before update on public.practice_settings
  for each row execute function public.guard_prefixes();

-- Whether each prefix can still be changed (for the Settings screen)
create or replace function public.prefixes_locked()
returns table (file_prefix_locked boolean, invoice_prefix_locked boolean)
language sql stable security definer set search_path = public
as $$
  select (select last_value > 0 from public.counters where name = 'patient_file'),
         (select last_value > 0 from public.counters where name = 'invoice')
  where public.is_staff();
$$;

-- ---------------------------------------------------------------------------
-- Rights
-- ---------------------------------------------------------------------------

revoke execute on function public.add_staff(text, text, public.staff_role, boolean, text) from public, anon;
revoke execute on function public.staff_list() from public, anon;
revoke execute on function public.prefixes_locked() from public, anon;
grant execute on function public.add_staff(text, text, public.staff_role, boolean, text) to authenticated;
grant execute on function public.staff_list() to authenticated;
grant execute on function public.prefixes_locked() to authenticated;
