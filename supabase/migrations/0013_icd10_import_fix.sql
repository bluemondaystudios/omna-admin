-- Omnacare Administrative: fix for importing the ICD-10 list on Supabase.
-- Supabase refuses a DELETE without a WHERE clause ("DELETE requires a WHERE clause", the safeupdate guard),
-- even inside a function, so replacing the whole list failed on the real project. Same function, with "where true".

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
    delete from public.icd10_codes where true;   -- the whole list: "where true" satisfies Supabase's safeupdate guard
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
