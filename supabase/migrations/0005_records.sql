-- Omnacare Administrative, phase 4: backups
--   * backup_restricted_data(): what only some people may copy into a backup. Admins get the documents index
--     (administrative kinds only, unless they are clinicians); clinician-admins also get the clinical summary and
--     signed notes. Including clinical data is logged in access_log.
--   * record_backup(): stamps practice_settings.last_backup_at (admins), for the reminder on Today.

-- Export events aren't about one patient
alter table public.access_log alter column patient_id drop not null;
alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical'));

create or replace function public.backup_restricted_data()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_clinical boolean := public.is_clinician();
  v_result   jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can make a backup';
  end if;

  select jsonb_build_object(
    'includes_clinical', v_clinical,
    'documents', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.uploaded_at)
      from public.documents d
      where v_clinical or not public.is_clinical_kind(d.kind)
    ), '[]'::jsonb),
    'patient_clinical', case when v_clinical then coalesce((select jsonb_agg(to_jsonb(c) order by c.patient_id) from public.patient_clinical c), '[]'::jsonb) end,
    -- Signed notes only: unsigned drafts are private to their author
    'clinical_notes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at) from public.clinical_notes n where n.signed_at is not null
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from public.clinical_notes where signed_at is not null)));
  end if;
  return v_result;
end;
$$;

create or replace function public.record_backup()
returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare
  v_at timestamptz := now();
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can make a backup';
  end if;
  update public.practice_settings set last_backup_at = v_at where id = 1;
  return v_at;
end;
$$;

revoke execute on function public.backup_restricted_data() from public, anon;
revoke execute on function public.record_backup() from public, anon;
grant execute on function public.backup_restricted_data() to authenticated;
grant execute on function public.record_backup() to authenticated;
