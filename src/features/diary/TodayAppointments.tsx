import { Link } from 'react-router';
import { useAppointments, useCheckIn } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { STATUS_LABEL, STATUS_TONE, localToIso, shiftDate, timeOf } from '../../lib/diary';
import { todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { whoLabel } from './AppointmentSheet';

/** Today's bookings on the Today screen, with a one-tap "Arrived". */
export function TodayAppointments() {
  const online = useOnline();
  const today = todayISO();
  const q = useAppointments(localToIso(today, '00:00'), localToIso(shiftDate(today, 1), '00:00'));
  const checkIn = useCheckIn();
  const items = (q.data ?? []).filter((a) => a.status !== 'cancelled');
  const waiting = items.filter((a) => a.status === 'booked').length;
  return (
    <section className="section">
      <div className="section-head">
        <h2>Today's appointments{items.length ? ` (${items.length})` : ''}</h2>
        <Link className="btn btn-link" to="/diary">Diary</Link>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && items.length === 0 ? <p className="muted small">Nothing booked today. <Link to="/diary?book=1">Book an appointment</Link>.</p> : null}
      {items.length > 0 ? (
        <ul className="list card">
          {items.map((a) => (
            <li key={a.id} className="row-with-action">
              <Link to={`/diary?open=${a.id}`} className="list-row">
                <span className="list-main">
                  <strong>{timeOf(a.starts_at)} · {whoLabel(a)}</strong>
                  <span className="muted small">{[a.reason, `${a.duration_minutes} min`].filter(Boolean).join(' · ')}</span>
                </span>
              </Link>
              {a.status === 'booked' && a.patient_id ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={!online || checkIn.isPending} onClick={() => void attempt(() => checkIn.mutateAsync(a.id))}>Mark arrived</button>
              ) : (
                <span className={`pill pill-${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {waiting > 0 ? <p className="muted small">{waiting} still to arrive.</p> : null}
      {checkIn.isError ? <p className="alert alert-error">{friendlyError(checkIn.error)}</p> : null}
    </section>
  );
}
