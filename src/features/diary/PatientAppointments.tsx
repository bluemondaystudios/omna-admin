import { Link } from 'react-router';
import { usePatientAppointments } from '../../lib/api';
import { STATUS_LABEL, STATUS_TONE, dateOf, dayLabel, localToIso, timeOf } from '../../lib/diary';
import { todayISO } from '../../lib/dates';

export function PatientAppointments({ patientId }: { patientId: string }) {
  const q = usePatientAppointments(patientId, localToIso(todayISO(), '00:00'));
  const items = (q.data ?? []).filter((a) => a.status !== 'cancelled');
  return (
    <section className="section">
      <div className="section-head">
        <h2>Appointments</h2>
        <Link className="btn btn-link" to={`/diary?book=1&patient=${patientId}`}>+ Book</Link>
      </div>
      {q.data && items.length === 0 ? <p className="muted small">Nothing booked.</p> : null}
      {items.length > 0 ? (
        <ul className="list card">
          {items.map((a) => (
            <li key={a.id}>
              <Link to={`/diary?date=${dateOf(a.starts_at)}&open=${a.id}`} className="list-row">
                <span className="list-main"><strong>{dayLabel(dateOf(a.starts_at))} at {timeOf(a.starts_at)}</strong><span className="muted small">{a.reason ?? `${a.duration_minutes} min`}</span></span>
                <span className={`pill pill-${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
