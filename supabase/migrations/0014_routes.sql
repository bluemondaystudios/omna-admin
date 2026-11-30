-- Omnacare Administrative, phase 2: visit routes
--   * appointments.visit_address: where a visit happens when it isn't the patient's home address (a daughter's
--     house, a care home), or the address of a caller who isn't registered yet. Empty means the patient's address.
--   Appointments are administrative (reception books them), so this follows the appointments table's rules and
--   grants. The route itself (stops, map links, gaps) is worked out in the app from the day's bookings.

alter table public.appointments
  add column visit_address text check (visit_address is null or (btrim(visit_address) <> '' and length(visit_address) <= 300));
