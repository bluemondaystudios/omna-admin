import { AuthorisationsToWatch } from '../funding/FundingSection';
import { RouteCard } from '../route/RouteCard';
import { MyActions } from '../team/MyActions';
import { Link } from 'react-router';
import { useStaff } from '../auth/StaffContext';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { formatDate, localDayBounds, todayISO } from '../../lib/dates';
import { greeting, greetingName } from '../../lib/greeting';
import { usePatientSearch, useSettings, useTodaysEncounters } from '../../lib/api';
import { backupDue, daysSinceBackup } from '../../lib/backupReminder';
import { TodayAppointments } from '../diary/TodayAppointments';
import { ageSex, patientName } from '../../lib/patientDisplay';

export function HomePage() {
  const staff = useStaff();
  const first = greetingName(staff?.display_name ?? '');
  const recent = usePatientSearch('', { limit: 5 });
  const settings = useSettings();
  const day = localDayBounds();
  const visits = useTodaysEncounters(day.start, day.end);
  const today = todayISO();

  return (
    <div className="page">
      <div className="page-head">
        <h1>
          {greeting(new Date().getHours())}
          {first ? `, ${first}` : ''}
        </h1>
        <p className="muted">{formatDate(today)}</p>
      </div>

      {staff?.is_admin && settings.data && backupDue(settings.data.last_backup_at) ? (
        <Link to="/backup" className="alert alert-warn backup-banner">
          <Icon name="download" size={18} />
          <span>
            {settings.data.last_backup_at ? `Last backup was ${daysSinceBackup(settings.data.last_backup_at)} days ago.` : 'No backup made yet.'} Make one now:
            it's the practice's own copy of every record.
          </span>
        </Link>
      ) : null}

      <div className="row-2 home-actions">
        <Link to="/patients" className="btn btn-secondary"><Icon name="users" /> Find patient</Link>
        <Link to="/patients/new" className="btn btn-primary"><Icon name="plus" /> New patient</Link>
      </div>

      <RouteCard />

      <TodayAppointments />

      <MyActions />

      <AuthorisationsToWatch />

      {visits.data && visits.data.length > 0 ? (
        <section className="section">
          <h2>Today's visits ({visits.data.length})</h2>
          <ul className="list card">
            {visits.data.map((v) => (
              <li key={v.id}>
                <Link to={`/patients/${v.patient_id}`} className="list-row">
                  <span className="list-main">
                    <strong>{v.patients ? patientName(v.patients) : 'Patient'}</strong>
                    <span className="muted small">{[new Date(v.seen_at).toTimeString().slice(0, 5), v.reason].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Icon name="chevron" className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="section">
        <h2>Recent patients</h2>
        {recent.data && recent.data.length === 0 ? (
          <EmptyState icon="users" title="No patients yet">
            Register your first patient with <strong>New patient</strong>.
          </EmptyState>
        ) : null}
        {recent.data && recent.data.length > 0 ? (
          <ul className="list card">
            {recent.data.map((p) => (
              <li key={p.id}>
                <Link to={`/patients/${p.id}`} className="list-row">
                  <span className="list-main">
                    <strong>{patientName(p)}</strong>
                    <span className="muted small">{[p.file_no, ageSex(p, today)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Icon name="chevron" className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
