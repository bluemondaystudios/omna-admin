import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useInvoiceBalances, useOpenClaims, useReceivedSince } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatZAR } from '../../lib/money';
import { formatDate, monthRange, todayISO } from '../../lib/dates';
import { displayStatus } from '../../lib/invoiceStatus';
import { FILTERS, isFilterId, matchesFilter, matchesSearch, type FilterId } from '../../lib/billing';
import { EmptyState } from '../../ui/EmptyState';
import { StatusPill } from '../../ui/StatusPill';
import { Icon } from '../../ui/Icon';

export function BillingPage() {
  const [params, setParams] = useSearchParams();
  const filter: FilterId = isFilterId(params.get('filter')) ? (params.get('filter') as FilterId) : 'all';
  const [search, setSearch] = useState('');
  const q = useInvoiceBalances();
  const claims = useOpenClaims();
  const received = useReceivedSince(monthRange(todayISO()).start);

  const all = q.data ?? [];
  const rows = useMemo(() => all.filter((r) => matchesFilter(r, filter) && matchesSearch(r, search)), [all, filter, search]);
  const owing = all.filter((r) => r.status === 'issued' && r.balance_cents > 0);
  const overdue = owing.filter((r) => r.is_overdue);
  const waiting = (claims.data ?? []).reduce((s, c) => s + Number(c.claimed_cents), 0);
  const count = (f: FilterId) => all.filter((r) => matchesFilter(r, f)).length;

  return (
    <div className="page">
      <div className="page-head with-back">
        <div className="page-title"><h1>Billing</h1></div>
        <Link to="/billing/new" className="btn btn-primary btn-sm"><Icon name="plus" size={20} /> New invoice</Link>
      </div>

      <div className="tiles">
        <div className="tile card"><span className="tile-label">Received this month</span><span className="tile-value">{formatZAR(received.data ?? 0)}</span></div>
        <div className="tile card tile-amber"><span className="tile-label">Outstanding</span><span className="tile-value">{formatZAR(owing.reduce((s, r) => s + r.balance_cents, 0))}</span><span className="tile-sub">{owing.length} invoice{owing.length === 1 ? '' : 's'}</span></div>
        <div className={`tile card${overdue.length > 0 ? ' tile-red' : ''}`}><span className="tile-label">Overdue</span><span className="tile-value">{overdue.length}</span><span className="tile-sub">{formatZAR(overdue.reduce((s, r) => s + r.balance_cents, 0))}</span></div>
        <div className="tile card"><span className="tile-label">Waiting on medical aids</span><span className="tile-value">{formatZAR(waiting)}</span><span className="tile-sub">{claims.data?.length ?? 0} open claim{claims.data?.length === 1 ? '' : 's'}</span></div>
      </div>

      <div className="chips" role="tablist" aria-label="Filter invoices">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={`chip${filter === f.id ? ' is-active' : ''}`}
            onClick={() => setParams(f.id === 'all' ? {} : { filter: f.id }, { replace: true })}>
            {f.label}{f.id !== 'all' && count(f.id) > 0 ? <span className="chip-count">{count(f.id)}</span> : null}
          </button>
        ))}
      </div>
      {all.length > 0 ? <input className="input search" type="search" placeholder="Invoice no., patient or file no." aria-label="Search invoices" value={search} onChange={(e) => setSearch(e.target.value)} /> : null}

      {q.isError ? <p className="alert alert-error">Couldn't load invoices. {friendlyError(q.error)}</p> : null}
      {q.data && all.length === 0 ? (
        <EmptyState icon="invoice" title="No invoices yet">Bill a visit from the patient's page, or tap <strong>New invoice</strong>. Drafts get a number only when you issue them.</EmptyState>
      ) : null}
      {q.data && all.length > 0 && rows.length === 0 ? <p className="muted center">Nothing here{search ? ` matching “${search}”` : ''}.</p> : null}
      {rows.length > 0 ? (
        <ul className="list card">
          {rows.map((r) => {
            const s = displayStatus(r);
            return (
              <li key={r.id}>
                <Link to={r.status === 'draft' ? `/billing/${r.id}/edit` : `/billing/${r.id}`} className="list-row">
                  <span className="list-main">
                    <strong className={r.status === 'void' ? 'struck' : ''}>{r.number ?? 'Draft'} · {r.patient_name}</strong>
                    <span className="muted small">{[r.issue_date ? formatDate(r.issue_date) : 'Not issued', r.bill_to === 'medical_aid' ? 'Medical aid' : 'Cash', r.file_no].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="list-side">
                    <span className="amount">{formatZAR(r.status === 'issued' && r.balance_cents > 0 && r.paid_cents > 0 ? r.balance_cents : r.total_cents)}</span>
                    <StatusPill status={s} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
