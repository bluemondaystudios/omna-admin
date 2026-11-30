-- Omnacare Administrative, phase 5: appointments diary
--   * Diary hours and slot length in practice_settings
--   * check_in_appointment(): the patient has arrived. Starts the visit (encounter) and links it to the
--     booking in one step, so a booking and its visit can't get out of step.
--   * Bookings keep their history: cancelled or no-show stays on record (no deleting once the day has passed).

alter table public.practice_settings
  add column diary_start  time not null default '09:00',   -- as on the website: Mon–Fri 09:00–17:00
  add column diary_end    time not null default '17:00',
  add column slot_minutes int  not null default 60 check (slot_minutes in (5, 10, 15, 20, 30, 45, 60)),
  add constraint diary_hours check (diary_end > diary_start);

create index appointments_clinician_starts_idx on public.appointments (clinician_id, starts_at);
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);

create or replace function public.check_in_appointment(p_appointment_id uuid)
returns public.appointments
language plpgsql security definer set search_path = public
as $$
declare
  v_app public.appointments;
  v_encounter uuid;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  select * into v_app from public.appointments where id = p_appointment_id for update;
  if not found then
    raise exception 'Appointment not found';
  end if;
  if v_app.patient_id is null then
    raise exception 'Register % as a patient first, then mark them as arrived', coalesce(v_app.caller_name, 'the caller');
  end if;
  if v_app.status <> 'booked' then
    raise exception 'This appointment is already marked as %', replace(v_app.status::text, '_', '-');
  end if;

  insert into public.encounters (patient_id, seen_at, kind, reason, clinician_id)
  values (v_app.patient_id, now(), v_app.kind, v_app.reason, v_app.clinician_id)
  returning id into v_encounter;

  update public.appointments set status = 'arrived', encounter_id = v_encounter where id = p_appointment_id
  returning * into v_app;
  return v_app;
end;
$$;

-- Past bookings are records: they can be cancelled or marked no-show, but not deleted
create or replace function public.guard_appointment_delete()
returns trigger language plpgsql as $$
begin
  if old.starts_at < now() - interval '1 day' or old.encounter_id is not null then
    raise exception 'Past or attended appointments are kept. Mark it as cancelled or no-show instead.';
  end if;
  return old;
end;
$$;
create trigger guard_appointment_delete before delete on public.appointments
  for each row execute function public.guard_appointment_delete();

revoke execute on function public.check_in_appointment(uuid) from public, anon;
grant execute on function public.check_in_appointment(uuid) to authenticated;
