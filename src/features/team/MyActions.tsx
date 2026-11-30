import { Link } from 'react-router';
import { useMyOpenActions } from '../../lib/api';
import { formatDate, todayISO } from '../../lib/dates';
import { canSeeClinical } from '../../lib/roles';
import { disciplineLabel } from '../../lib/disciplines';
import { isOverdue } from '../../lib/team';
import { useStaff } from '../auth/StaffContext';
import { Icon } from '../../ui/Icon';

/** Today: actions given to me at case conferences, not yet done. Shown only when there are some. */
export function MyActions() {
  const staff = useStaff();
  const q = useMyOpenActions(canSeeClinical(staff));
  const today = todayISO();
  if (!q.data || q.data.length === 0) return null;
  return (
    <section className="section">
      <h2>My actions ({q.data.length})</h2>
      <ul className="list card">
        {q.data.map((a) => (
          <li key={a.id}>
            <Link to={`/patients/${a.patient_id}/team`} className="list-row">
              <span className="list-main">
                <strong>{a.description}</strong>
                <span className="muted small">
                  {[a.patient_name, disciplineLabel(a.discipline), a.due_on ? `due ${formatDate(a.due_on)}` : `agreed ${formatDate(a.held_on)}`].filter(Boolean).join(' · ')}
                  {isOverdue({ due_on: a.due_on, done_at: null }, today) ? <span className="text-red"> · overdue</span> : null}
                </span>
              </span>
              <Icon name="chevron" className="muted" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
