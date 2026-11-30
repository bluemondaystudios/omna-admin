-- Omnacare Administrative: give the first logins access. Run AFTER all-migrations.sql, and after creating
-- the logins in Supabase (Authentication → Users → Add user). Put each person's login email in below, then Run.
-- Everyone else (the other therapists) is added in the app: More → Staff → Add.

insert into public.staff (user_id, display_name, role, is_admin, discipline, job_title)
select id, 'Dr A.H. Narotam', 'clinician', true, 'physiotherapy', 'Medical Doctor & Physiotherapist'
from auth.users where lower(email) = lower('DR-NAROTAM-LOGIN-EMAIL');

insert into public.staff (user_id, display_name, role, is_admin, discipline, job_title)
select id, 'Faatimah Essop', 'clinician', true, 'speech_audiology', 'Speech Therapist & Audiologist'
from auth.users where lower(email) = lower('FAATIMAH-LOGIN-EMAIL');

insert into public.staff (user_id, display_name, role, is_admin)
select id, 'Blue Monday Studios', 'reception', true
from auth.users where lower(email) = lower('admin@bluemondaystudios.co.za');

-- Check: this should list all three. If someone is missing, their email above doesn't match their login.
select s.display_name, s.role, s.is_admin, s.discipline, u.email from public.staff s join auth.users u on u.id = s.user_id;
