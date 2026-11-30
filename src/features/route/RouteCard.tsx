import { Link } from 'react-router';
import { useAppointments, useStaffList } from '../../lib/api';
import { todayISO } from '../../lib/dates';
import { localToIso, shiftDate, timeOf } from '../../lib/diary';
import { buildRoute } from '../../lib/route';
import { Icon } from '../../ui/Icon';

/** Today, for a clinician with home visits booked: how many, from when, and a link to the route. */
export function RouteCard() {
  const staff = useStaffList();
  const me = staff.data?.find((s) => s.is_me);
  const today = todayISO();
  const q = useAppointments(localToIso(today, '00:00'), localToIso(shiftDate(today, 1), '00:00'));
  if (!me || me.role !== 'clinician') return null;
  const stops = buildRoute(q.data ?? [], me.user_id).filter((s) => s.appointment.kind === 'home_visit');
  if (stops.length === 0) return null;
  const left = stops.filter((s) => s.appointment.status === 'booked');
  const next = left[0];
  return (
    <Link to="/route" className="card list-row route-card">
      <span className="list-icon"><Icon name="home" /></span>
      <span className="list-main wrap">
        <strong>My route today: {stops.length} home visit{stops.length === 1 ? '' : 's'}</strong>
        <span className="muted small">{next ? `Next: ${timeOf(next.appointment.starts_at)}${next.address ? ` · ${next.address.split('\n')[0]}` : ''}` : 'All visits done'}</span>
      </span>
      <Icon name="chevron" className="muted" />
    </Link>
  );
}
