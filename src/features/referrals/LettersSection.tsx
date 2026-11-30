import { useState } from 'react';
import { Link } from 'react-router';
import { recordLetterSent } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime } from '../../lib/dates';
import { LETTER_KIND_LABELS, letterFileName, letterShareText } from '../../lib/letters';
import { letterPdfFile } from '../../lib/pdf/letterPdf';
import { logoDataUrl } from '../../lib/logo';
import { downloadFile, shareOrDownload } from '../../lib/sharePdf';
import { useOnline } from '../../lib/useOnline';
import type { ReportLetter } from '../../lib/types';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function LetterCard({ letter }: { letter: ReportLetter }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(letter.last_sent_at);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const s = letter.snapshot;
  const text = letterShareText(letter.kind, s);

  async function send(mode: 'share' | 'download') {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const file = letterPdfFile({ kind: letter.kind, letterDate: letter.letter_date, snapshot: s, logoDataUrl: await logoDataUrl() },
        letterFileName(letter.kind, s.patient.first_name, s.patient.last_name, letter.letter_date));
      const outcome = mode === 'share' ? await shareOrDownload(file, `${LETTER_KIND_LABELS[letter.kind]}: ${s.patient.first_name} ${s.patient.last_name}`, text) : (downloadFile(file), 'downloaded' as const);
      if (outcome === 'cancelled') return;
      await recordLetterSent(letter.id);
      setSentAt(new Date().toISOString());
      if (outcome === 'downloaded') setMessage(mode === 'share' ? 'This browser can’t share files, so the PDF was downloaded. Attach it to an email:' : 'PDF downloaded.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const mailto = s.referrer?.email
    ? `mailto:${s.referrer.email}?subject=${encodeURIComponent(`${LETTER_KIND_LABELS[letter.kind]}: ${s.patient.first_name} ${s.patient.last_name}`)}&body=${encodeURIComponent(text)}`
    : null;

  return (
    <article className="plan card">
      <div className="plan-head">
        <h3>{LETTER_KIND_LABELS[letter.kind]}</h3>
        <span className="muted small">{formatDate(letter.letter_date)}</span>
      </div>
      <p className="small">
        To {s.referrer ? s.referrer.name : <span className="muted">no named practitioner</span>}
        {s.plan ? <span className="muted"> · {s.plan.condition}</span> : null}
      </p>
      <p className="muted small">By {s.author?.name ?? 'unknown'} · {sentAt ? `last sent ${formatDateTime(sentAt)}` : 'not sent yet'}</p>
      <div className="note-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={!online || busy} onClick={() => void send('share')}><Icon name="mail" size={20} /> Send</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!online || busy} onClick={() => void send('download')}><Icon name="download" size={20} /> PDF</button>
      </div>
      {message ? (
        <p className="alert alert-info" role="status">{message} {message.includes('email') && mailto ? <a className="btn btn-link" href={mailto}>Email {s.referrer!.name}</a> : null}</p>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">Couldn't make the PDF. {error}</p> : null}
    </article>
  );
}

export function LettersSection({ patientId, letters }: { patientId: string; letters: ReportLetter[] }) {
  return (
    <section className="section" id="letters">
      <div className="section-head">
        <h2>Letters</h2>
        <Link className="btn btn-link" to={`/patients/${patientId}/letters/new`}>+ Letter</Link>
      </div>
      {letters.length === 0 ? (
        <EmptyState icon="mail" title="No letters yet">Write a progress or discharge report to the referring doctor with <strong>+ Letter</strong>, or <strong>Write report</strong> on a treatment plan. It fills in the condition, sessions and scores for you.</EmptyState>
      ) : (
        <div className="plans">{letters.map((l) => <LetterCard key={l.id} letter={l} />)}</div>
      )}
      <p className="muted small">Letters are kept as written. To correct one, write a new letter.</p>
    </section>
  );
}
