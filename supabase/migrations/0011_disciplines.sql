-- Omnacare Administrative, phase 0: a multidisciplinary team
--   * staff.discipline (physiotherapy, occupational therapy, speech therapy, audiology, both speech and audiology,
--     medicine, dietetics, psychology, nursing, other) and staff.job_title (printed on letters, e.g. "Speech Therapist
--     & Audiologist"). Admins set them; anyone may see them.
--   * treatment_plans.discipline: each discipline keeps its own plan for a patient (a new plan takes the author's
--     discipline). save_plan() gains p_discipline.
--   * The clinical record names each note's author with their discipline, and each plan's author.
--   * Letters print the author's job title and the plan's discipline.
--   * The whole team sees every patient's clinical record (practice's decision); every look is still logged.

alter table public.staff
  add column discipline text check (discipline in ('physiotherapy', 'occupational_therapy', 'speech_therapy', 'audiology', 'speech_audiology', 'medicine', 'dietetics', 'psychology', 'nursing', 'other')),
  add column job_title  text check (length(job_title) <= 80);

alter table public.treatment_plans
  add column discipline text check (discipline in ('physiotherapy', 'occupational_therapy', 'speech_therapy', 'audiology', 'speech_audiology', 'medicine', 'dietetics', 'psychology', 'nursing', 'other'));

drop function public.staff_list();
create or replace function public.staff_list()
returns table (user_id uuid, display_name text, role public.staff_role, is_admin boolean, hpcsa_no text, active boolean, email text, is_me boolean,
               discipline text, job_title text)
language sql stable security definer set search_path = public
as $$
  select s.user_id, s.display_name, s.role, s.is_admin, s.hpcsa_no, s.active,
         case when public.is_admin() then u.email end,
         s.user_id = auth.uid(), s.discipline, s.job_title
  from public.staff s join auth.users u on u.id = s.user_id
  where public.is_staff()
  order by s.active desc, s.display_name;
$$;
revoke execute on function public.staff_list() from public, anon;
grant execute on function public.staff_list() to authenticated;

drop function public.add_staff(text, text, public.staff_role, boolean, text);
create or replace function public.add_staff(p_email text, p_display_name text, p_role public.staff_role, p_is_admin boolean default false,
                                            p_hpcsa_no text default null, p_discipline text default null, p_job_title text default null)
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
  insert into public.staff (user_id, display_name, role, is_admin, hpcsa_no, discipline, job_title)
  values (v_user_id, btrim(p_display_name), p_role, coalesce(p_is_admin, false), nullif(btrim(p_hpcsa_no), ''),
          nullif(p_discipline, ''), nullif(btrim(p_job_title), ''))
  returning * into v_staff;
  return v_staff;
end;
$$;
revoke execute on function public.add_staff(text, text, public.staff_role, boolean, text, text, text) from public, anon;
grant execute on function public.add_staff(text, text, public.staff_role, boolean, text, text, text) to authenticated;

drop function public.save_plan(uuid, uuid, text, text[], text, int, date, uuid);
create or replace function public.save_plan(
  p_id uuid, p_patient_id uuid, p_condition text, p_icd10_codes text[], p_goals text,
  p_planned_sessions int, p_started_on date, p_referrer_id uuid default null, p_discipline text default null)
returns public.treatment_plans
language plpgsql security definer set search_path = public
as $$
declare
  v_plan public.treatment_plans;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if p_condition is null or btrim(p_condition) = '' then
    raise exception 'Say what condition is being treated';
  end if;
  if p_id is null then
    if not exists (select 1 from public.patients where id = p_patient_id) then
      raise exception 'Patient not found';
    end if;
    insert into public.treatment_plans (patient_id, condition, icd10_codes, goals, planned_sessions, started_on, referrer_id, discipline)
    values (p_patient_id, btrim(p_condition), coalesce(p_icd10_codes, '{}'), nullif(btrim(p_goals), ''),
            p_planned_sessions, coalesce(p_started_on, current_date),
            coalesce(p_referrer_id, (select referrer_id from public.patients where id = p_patient_id)),
            coalesce(p_discipline, (select discipline from public.staff where user_id = auth.uid())))
    returning * into v_plan;
  else
    select * into v_plan from public.treatment_plans where id = p_id for update;
    if not found or v_plan.patient_id <> p_patient_id then
      raise exception 'Treatment plan not found';
    end if;
    if v_plan.status <> 'active' then
      raise exception 'This plan has ended. Reopen it before changing it.';
    end if;
    update public.treatment_plans
    set condition = btrim(p_condition), icd10_codes = coalesce(p_icd10_codes, '{}'), goals = nullif(btrim(p_goals), ''),
        planned_sessions = p_planned_sessions, started_on = coalesce(p_started_on, started_on), referrer_id = p_referrer_id,
        discipline = coalesce(p_discipline, discipline)
    where id = p_id
    returning * into v_plan;
  end if;
  return v_plan;
end;
$$;
revoke execute on function public.save_plan(uuid, uuid, text, text[], text, int, date, uuid, text) from public, anon;
grant execute on function public.save_plan(uuid, uuid, text, text[], text, int, date, uuid, text) to authenticated;

create or replace function public.create_report_letter(
  p_patient_id uuid, p_plan_id uuid, p_kind text, p_referrer_id uuid, p_letter_date date, p_text jsonb, p_include_scores boolean default true)
returns public.report_letters
language plpgsql security definer set search_path = public
as $$
declare
  v_plan    public.treatment_plans;
  v_letter  public.report_letters;
  v_snap    jsonb;
  v_scores  jsonb := '[]'::jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  if p_kind not in ('progress', 'discharge') then
    raise exception 'A letter is a progress report or a discharge report';
  end if;
  if coalesce(p_letter_date, current_date) > current_date then
    raise exception 'A letter cannot be dated in the future';
  end if;
  if p_plan_id is not null then
    select * into v_plan from public.treatment_plans where id = p_plan_id and patient_id = p_patient_id;
    if not found then
      raise exception 'That treatment plan belongs to a different patient';
    end if;
  end if;
  if p_referrer_id is not null and not exists (select 1 from public.referrers where id = p_referrer_id) then
    raise exception 'Referrer not found';
  end if;
  if not exists (select 1 from jsonb_each_text(coalesce(p_text, '{}'::jsonb)) t where btrim(t.value) <> '')
     and p_plan_id is null then
    raise exception 'Write something in the letter, or link it to a treatment plan';
  end if;

  -- First and latest score of each measure on this plan
  if p_plan_id is not null and coalesce(p_include_scores, true) then
    select coalesce(jsonb_agg(s order by s ->> 'kind', s ->> 'label', s ->> 'side'), '[]'::jsonb) into v_scores
    from (
      select jsonb_build_object(
        'kind', kind, 'label', label, 'side', side, 'unit', unit,
        'first_value', (array_agg(value order by measured_on, created_at))[1],
        'first_on',    (array_agg(measured_on order by measured_on, created_at))[1],
        'last_value',  (array_agg(value order by measured_on desc, created_at desc))[1],
        'last_on',     (array_agg(measured_on order by measured_on desc, created_at desc))[1],
        'count', count(*)) s
      from public.outcome_measures
      where plan_id = p_plan_id
      group by kind, lower(label), label, side, unit
    ) x;
  end if;

  v_snap := jsonb_build_object(
    'practice', (select jsonb_build_object('practice_name', practice_name, 'practice_no', practice_no, 'address', address,
                                           'phone', phone, 'email', email) from public.practice_settings where id = 1),
    'author', (select jsonb_build_object('name', display_name, 'hpcsa_no', hpcsa_no, 'discipline', discipline, 'job_title', job_title)
               from public.staff where user_id = auth.uid()),
    'patient', (select jsonb_build_object('first_name', first_name, 'last_name', last_name, 'file_no', file_no,
                                          'date_of_birth', date_of_birth, 'id_number', id_number)
                from public.patients where id = p_patient_id),
    'referrer', (select to_jsonb(r) - 'created_at' - 'updated_at' - 'active' from public.referrers r where r.id = p_referrer_id),
    'plan', case when p_plan_id is null then null else
      jsonb_build_object('condition', v_plan.condition, 'discipline', v_plan.discipline, 'icd10_codes', to_jsonb(v_plan.icd10_codes), 'goals', v_plan.goals,
        'planned_sessions', v_plan.planned_sessions, 'started_on', v_plan.started_on, 'status', v_plan.status,
        'ended_on', v_plan.ended_on, 'outcome_summary', v_plan.outcome_summary,
        'sessions_done', (select count(*) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)),
        'first_visit', (select min((e.seen_at at time zone 'Africa/Johannesburg')::date) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)),
        'last_visit', (select max((e.seen_at at time zone 'Africa/Johannesburg')::date) from public.encounters e where e.patient_id = p_patient_id
                            and (e.seen_at at time zone 'Africa/Johannesburg')::date between v_plan.started_on and coalesce(v_plan.ended_on, 'infinity'::date)))
    end,
    'scores', v_scores,
    'text', (select coalesce(jsonb_object_agg(key, btrim(value)), '{}'::jsonb) from jsonb_each_text(coalesce(p_text, '{}'::jsonb))
             where key in ('to_note', 'findings', 'treatment', 'progress', 'recommendations') and btrim(value) <> '')
  );

  insert into public.report_letters (patient_id, plan_id, referrer_id, kind, letter_date, snapshot)
  values (p_patient_id, p_plan_id, p_referrer_id, p_kind, coalesce(p_letter_date, current_date), v_snap)
  returning * into v_letter;
  perform public.log_access(p_patient_id, 'create_report', p_kind || ' report');
  return v_letter;
end;
$$;

create or replace function public.patient_clinical_record(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  perform public.log_access(p_patient_id, 'view_clinical_record');

  select jsonb_build_object(
    'summary', (select to_jsonb(pc) from public.patient_clinical pc where pc.patient_id = p_patient_id),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(n) || jsonb_build_object('author_name', s.display_name, 'author_discipline', s.discipline)
                       order by n.created_at desc)
      from public.clinical_notes n left join public.staff s on s.user_id = n.author
      where n.patient_id = p_patient_id
        and (n.signed_at is not null or n.author = auth.uid())   -- others' unsigned drafts stay private
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(to_jsonb(tp) || jsonb_build_object('author_name', (select display_name from public.staff where user_id = tp.created_by), 'sessions_done', (
               select count(*) from public.encounters e
               where e.patient_id = tp.patient_id
                 and (e.seen_at at time zone 'Africa/Johannesburg')::date between tp.started_on and coalesce(tp.ended_on, 'infinity'::date)))
             order by (tp.status = 'active') desc, tp.started_on desc, tp.created_at desc)
      from public.treatment_plans tp where tp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'measures', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at)
      from public.outcome_measures m where m.patient_id = p_patient_id
    ), '[]'::jsonb),
    'programmes', coalesce((
      select jsonb_agg(to_jsonb(hp) || jsonb_build_object('items', coalesce((
               select jsonb_agg(to_jsonb(i) order by i.position) from public.home_programme_items i where i.programme_id = hp.id
             ), '[]'::jsonb))
             order by (hp.status = 'active') desc, hp.created_at desc)
      from public.home_programmes hp where hp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'letters', coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at desc)
      from public.report_letters rl where rl.patient_id = p_patient_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
