import { useState } from 'react';
import { Link } from 'react-router';
import { recordFunderReportSent } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime } from '../../lib/dates';
import { funderReportFileName, requestSummary } from '../../lib/funding';
import { funderReportPdfFile } from '../../lib/pdf/funderReportPdf';
import { logoDataUrl } from '../../lib/logo';
import { downloadFile, shareOrDownload } from '../../lib/sharePdf';
import { useOnline } from '../../lib/useOnline';
import type { FunderReport } from '../../lib/types';
import { Icon } from '../../ui/Icon';

function ReportCard({ r }: { r: FunderReport }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(r.last_sent_at);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const s = r.snapshot;
  const who = `${s.patient.first_name} ${s.patient.last_name}`;
  const to = s.authorisations.find((a) => a.case_manager_email)?.case_manager_email ?? s.funder.email;
  const text = `Good day, please find attached the rehabilitation progress report for ${who} (${formatDate(r.period_from)} to ${formatDate(r.period_to)}). Kind regards, ${s.author?.name ?? s.practice.practice_name}, ${s.practice.practice_name}`;

  async function send(mode: 'share' | 'download') {
    setBusy(true); setError(null); setMessage(null);
    try {
      const file = funderReportPdfFile({ periodFrom: r.period_from, periodTo: r.period_to, createdOn: r.created_at.slice(0, 10), snapshot: s, logoDataUrl: await logoDataUrl() },
        funderReportFileName(s.patient.first_name, s.patient.last_name, r.created_at.slice(0, 10)));
      const outcome = mode === 'share' ? await shareOrDownload(file, `Progress report: ${who}`, text) : (downloadFile(file), 'downloaded' as const);
      if (outcome === 'cancelled') return;
      await recordFunderReportSent(r.id);
      setSentAt(new Date().toISOString());
      if (outcome === 'downloaded') setMessage(mode === 'share' ? 'This browser can’t share files, so the PDF was downloaded. Attach it to an email:' : 'PDF downloaded.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  const mailto = to ? `mailto:${to}?subject=${encodeURIComponent(`Progress report: ${who}`)}&body=${encodeURIComponent(text)}` : null;
  const asked = requestSummary(s.text.disciplines);
  return (
    <article className="plan card">
      <div className="plan-head">
        <h3>{s.funder.name}</h3>
        <span className="muted small">{formatDate(r.created_at.slice(0, 10))}</span>
      </div>
      <p className="small">{formatDate(r.period_from)} to {formatDate(r.period_to)}{asked ? <span className="muted"> · asks for {asked}</span> : null}</p>
      <p className="muted small">By {s.author?.name ?? 'unknown'} · {sentAt ? `last sent ${formatDateTime(sentAt)}` : 'not sent yet'}</p>
      <div className="note-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={!online || busy} onClick={() => void send('share')}><Icon name="mail" size={20} /> Send</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!online || busy} onClick={() => void send('download')}><Icon name="download" size={20} /> PDF</button>
      </div>
      {message ? <p className="alert alert-info" role="status">{message} {message.includes('email') && mailto ? <a className="btn btn-link" href={mailto}>Email {to}</a> : null}</p> : null}
      {error ? <p className="alert alert-error" role="alert">Couldn't make the PDF. {error}</p> : null}
    </article>
  );
}

export function FunderReportsSection({ patientId, reports }: { patientId: string; reports: FunderReport[] }) {
  return (
    <section className="section" id="funder-reports">
      <div className="section-head">
        <h2>Funder reports</h2>
        <Link className="btn btn-link" to={`/patients/${patientId}/funder-reports/new`}>+ Funder report</Link>
      </div>
      {reports.length === 0 ? (
        <p className="muted small">No funder reports yet. A report pulls together every discipline's plan, sessions and scores for the medical aid or case manager, with your words and any further sessions you're asking for.</p>
      ) : (
        <div className="plans">{reports.map((r) => <ReportCard key={r.id} r={r} />)}</div>
      )}
    </section>
  );
}
