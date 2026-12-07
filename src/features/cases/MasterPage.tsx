import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useCases, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import { DISCIPLINES, disciplineLabel } from '../../lib/disciplines';
import { ASSESSMENT_LABEL, CHECKLIST, filterCases, masterCsv, masterFileName, type CaseFilter } from '../../lib/cases';
import { downloadFile } from '../../lib/sharePdf';
import type { CaseRow } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { CaseCard } from './CasesSection';

const DONE = '✓';

function TableRow({ c }: { c: CaseRow }) {
  const low = c.sessions_allocated > 0 && c.sessions_balance <= 2;
  return (
    <tr className={c.active ? '' : 'is-inactive'}>
      <td><Link to={`/patients/${c.patient_id}/cases/${c.id}`}><strong>{c.first_name} {c.last_name}</strong></Link><span className="muted small block">{c.file_no}</span></td>
      <td>{disciplineLabel(c.discipline)}<span className="muted small block">{c.therapist_name ?? '–'}</span></td>
      <td>{c.payment_type === 'medical_aid' || c.scheme_name ? (c.scheme_name ?? 'Medical aid') : c.payment_type === 'cash' ? 'Cash' : c.payment_type === 'eft' ? 'EFT' : '–'}
        <span className="muted small block">{c.auth_reference ? `PMB ${c.auth_reference}` : ''}{c.auth_to ? ` · to ${formatDate(c.auth_to)}` : ''}</span></td>
      <td className="num">{c.sessions_allocated || '–'}</td>
      <td className="num">{c.sessions_previous}</td>
      <td className="num">{c.sessions_current}</td>
      <td className="num">{c.sessions_total}</td>
      <td className={`num${low ? ' text-red' : ''}`}>{c.sessions_allocated ? c.sessions_balance : '–'}</td>
      {CHECKLIST.map((s) => <td key={s.key} className="center" title={c[s.key] ? `${s.label}: ${formatDate(c[s.key]!)}` : `${s.label}: not yet`}>{c[s.key] ? DONE : ''}</td>)}
      <td className="num"><strong>{c.pct_complete}%</strong></td>
      <td className="center">{c.commission ? DONE : ''}</td>
      <td>{ASSESSMENT_LABEL[c.assessment_invoice]}</td>
      <td className="small">{c.action_note}</td>
    </tr>
  );
}

/** The patient master: every case as one list, like the practice's spreadsheet, with filters and an Excel export. */
export function MasterPage() {
  const q = useCases(null);
  const staff = useStaffList();
  const [f, setF] = useState<CaseFilter>({ show: 'active', attention: '' });
  const rows = useMemo(() => filterCases(q.data ?? [], f), [q.data, f]);
  const therapists = (staff.data ?? []).filter((s) => s.role === 'clinician');
  const set = <K extends keyof CaseFilter>(k: K, v: CaseFilter[K]) => setF((x) => ({ ...x, [k]: v }));

  return (
    <div className="page page-wide">
      <PageHeader title="Patient master" sub="Every case: one row per patient per discipline">
        <button type="button" className="btn btn-secondary btn-sm" disabled={!rows.length}
          onClick={() => downloadFile(new File([masterCsv(rows)], masterFileName(todayISO()), { type: 'text/csv' }))}>
          <Icon name="download" size={18} /> Excel
        </button>
      </PageHeader>
      <div className="master-filters">
        <input className="input" type="search" aria-label="Search cases" placeholder="Name, file no., PMB no., phone" value={f.search ?? ''} onChange={(e) => set('search', e.target.value)} />
        <select className="input" aria-label="Discipline" value={f.discipline ?? ''} onChange={(e) => set('discipline', e.target.value || undefined)}>
          <option value="">All disciplines</option>
          {DISCIPLINES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
        <select className="input" aria-label="Therapist" value={f.therapist ?? ''} onChange={(e) => set('therapist', e.target.value || undefined)}>
          <option value="">All therapists</option>
          {therapists.map((s) => <option key={s.user_id} value={s.user_id}>{s.display_name}</option>)}
        </select>
        <select className="input" aria-label="Show" value={f.show} onChange={(e) => set('show', e.target.value as CaseFilter['show'])}>
          <option value="active">Active</option>
          <option value="inactive">Not active</option>
          <option value="all">All</option>
        </select>
      </div>
      <div className="chips" role="tablist" aria-label="Needs attention">
        {([['', 'All'], ['incomplete', 'Status not complete'], ['low', '2 or fewer sessions left'], ['invoice', 'Assessment invoice open']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={f.attention === k} className={`chip${f.attention === k ? ' is-active' : ''}`} onClick={() => set('attention', k)}>{label}</button>
        ))}
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && q.data.length === 0 ? (
        <EmptyState icon="idCard" title="No cases yet">Open a patient and add a case for each discipline treating them (<strong>+ Case</strong>). They all appear here.</EmptyState>
      ) : null}
      {q.data && q.data.length > 0 && rows.length === 0 ? <p className="muted">No case matches these filters.</p> : null}
      <p className="muted small" role="status">{rows.length} {rows.length === 1 ? 'case' : 'cases'}</p>

      <div className="master-cards">{rows.map((c) => <CaseCard key={c.id} c={c} />)}</div>
      <div className="master-table-wrap">
        <table className="master-table">
          <thead>
            <tr>
              <th>Patient</th><th>Discipline · therapist</th><th>Funding</th>
              <th className="num">Alloc.</th><th className="num">Prev.</th><th className="num">Here</th><th className="num">Total</th><th className="num">Bal.</th>
              {CHECKLIST.map((s) => <th key={s.key} className="center vertical" title={s.label}><span>{s.short}</span></th>)}
              <th className="num">%</th><th>Comm.</th><th>Assessment</th><th>Notes / actions</th>
            </tr>
          </thead>
          <tbody>{rows.map((c) => <TableRow key={c.id} c={c} />)}</tbody>
        </table>
      </div>
    </div>
  );
}
