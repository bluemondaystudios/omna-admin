import { Link } from 'react-router';
import { usePatientInvoices } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatZAR } from '../../lib/money';
import { formatDate } from '../../lib/dates';
import { displayStatus } from '../../lib/invoiceStatus';
import { StatusPill } from '../../ui/StatusPill';

export function AccountSection({ patientId }: { patientId: string }) {
  const q = usePatientInvoices(patientId);
  const rows = q.data ?? [];
  const owing = rows.filter((r) => r.status === 'issued').reduce((s, r) => s + Math.max(0, r.balance_cents), 0);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Account{rows.length > 0 ? ` · ${formatZAR(owing)} owing` : ''}</h2>
        <Link className="btn btn-link" to={`/billing/new?patient=${patientId}`}>+ New invoice</Link>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && rows.length === 0 ? <p className="muted small">No invoices yet.</p> : null}
      {rows.length > 0 ? (
        <ul className="list card">
          {rows.slice(0, 6).map((r) => (
            <li key={r.id}>
              <Link to={r.status === 'draft' ? `/billing/${r.id}/edit` : `/billing/${r.id}`} className="list-row">
                <span className="list-main">
                  <strong className={r.status === 'void' ? 'struck' : ''}>{r.number ?? 'Draft'}</strong>
                  <span className="muted small">{[r.issue_date && formatDate(r.issue_date), r.bill_to === 'medical_aid' ? 'Medical aid' : 'Cash'].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="list-side"><span className="amount">{formatZAR(r.total_cents)}</span><StatusPill status={displayStatus(r)} /></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length > 6 ? <Link className="btn btn-link" to="/billing">All {rows.length} invoices are in Billing</Link> : null}
    </section>
  );
}
