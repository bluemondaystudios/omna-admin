import { Link, Navigate, useSearchParams } from 'react-router';
import { useAccessLog, usePatient, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { patientName } from '../../lib/patientDisplay';
import type { AccessLogEntry } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';

const ACTIONS: Record<AccessLogEntry['action'], string> = {
  view_clinical_record: 'Opened the clinical record',
  view_documents: 'Viewed the list of documents',
  open_document: 'Opened a document',
};

export function AccessLogPage() {
  const me = useStaff();
  const [params] = useSearchParams();
  const patientId = params.get('patient') ?? undefined;
  const log = useAccessLog(patientId);
  const staff = useStaffList();
  const patient = usePatient(patientId);
  if (!me?.is_admin) return <Navigate to="/more" replace />;
  const who = (id: string) => staff.data?.find((s) => s.user_id === id)?.display_name ?? 'Former staff member';

  return (
    <div className="page">
      <PageHeader
        title="Access log"
        back={patientId ? `/patients/${patientId}` : '/more'}
        sub={patientId && patient.data ? `Who opened ${patientName(patient.data)}'s clinical information` : 'Who opened clinical information, newest first'}
      />
      {log.isError ? <p className="alert alert-error">Couldn't load the log. {friendlyError(log.error)}</p> : null}
      {log.data && log.data.length === 0 ? <EmptyState icon="shield" title="Nothing yet">Each time someone opens a clinical record or a document, it's listed here.</EmptyState> : null}
      {log.data && log.data.length > 0 ? (
        <ul className="list card">
          {log.data.map((e) => (
            <li key={e.id} className="list-row static">
              <span className="list-main wrap">
                <strong>{who(e.actor)}</strong>
                <span className="small">
                  {ACTIONS[e.action]}
                  {e.detail ? `: ${e.detail}` : ''}
                  {!patientId && e.patients ? (
                    <> · <Link to={`/patients/${e.patient_id}`}>{e.patients.first_name} {e.patients.last_name}</Link>{e.patients.file_no ? ` (${e.patients.file_no})` : ''}</>
                  ) : null}
                </span>
                <span className="muted small">{formatDateTime(e.at)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="muted small">The log can't be edited or deleted. Showing the latest 200 entries.</p>
    </div>
  );
}
