import { useState } from 'react';
import { Link } from 'react-router';
import { exerciseImagesForPdf, recordProgrammeShared, useSetProgrammeStatus, useSettings } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { doseText, programmeFileName, programmeShareText } from '../../lib/exercises';
import { programmePdfFile } from '../../lib/pdf/programmePdf';
import { downloadFile, shareOrDownload } from '../../lib/sharePdf';
import { whatsAppLink } from '../../lib/whatsapp';
import type { HomeProgramme, Patient } from '../../lib/types';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { logoDataUrl } from '../../lib/logo';

function ProgrammeCard({ programme, patient }: { programme: HomeProgramme; patient: Patient }) {
  const online = useOnline();
  const settings = useSettings();
  const status = useSetProgrammeStatus();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharedAt, setSharedAt] = useState(programme.last_shared_at);
  const active = programme.status === 'active';
  const practiceName = settings.data?.practice_name ?? 'Omnacare';
  const text = programmeShareText(patient.preferred_name || patient.first_name, practiceName);

  async function pdf(): Promise<File> {
    if (!settings.data) throw new Error('The practice details are still loading. Try again in a moment.');
    const [images, logo] = await Promise.all([
      exerciseImagesForPdf(programme.items.map((i) => i.image_path).filter((p): p is string => !!p)),
      logoDataUrl(),
    ]);
    return programmePdfFile(
      { programme, patient, practice: settings.data, dateIso: todayISO(), images, logoDataUrl: logo },
      programmeFileName(patient.first_name, patient.last_name, todayISO()),
    );
  }

  async function send(mode: 'share' | 'download') {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const file = await pdf();
      let outcome: 'shared' | 'cancelled' | 'downloaded' = 'downloaded';
      if (mode === 'share') outcome = await shareOrDownload(file, programme.title, text);
      else downloadFile(file);
      if (outcome === 'cancelled') return;
      await recordProgrammeShared(programme.id);
      setSharedAt(new Date().toISOString());
      if (outcome === 'downloaded') setMessage(mode === 'share' ? 'This browser can’t share files, so the PDF was downloaded. Send it from WhatsApp:' : 'PDF downloaded.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`plan card${active ? '' : ' plan-ended'}`}>
      <div className="plan-head">
        <h3>{programme.title}</h3>
        <span className={`pill ${active ? 'pill-blue' : 'pill-grey'}`}>{active ? 'Active' : 'Stopped'}</span>
      </div>
      <p className="muted small">
        {programme.items.length} exercise{programme.items.length === 1 ? '' : 's'} · started {formatDate(programme.created_at.slice(0, 10))}
        {sharedAt ? ` · last sent ${formatDateTime(sharedAt)}` : ' · not sent yet'}
      </p>
      <ol className="programme-list">
        {programme.items.map((i) => (
          <li key={i.id}><strong>{i.name}</strong>{doseText(i) ? <span className="muted small"> · {doseText(i)}</span> : null}</li>
        ))}
      </ol>
      <div className="note-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={!online || busy} onClick={() => void send('share')}><Icon name="chat" size={20} /> Send to patient</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!online || busy} onClick={() => void send('download')}><Icon name="download" size={20} /> PDF</button>
        {active ? (
          <>
            <Link className="btn btn-secondary btn-sm" to={`/patients/${patient.id}/programmes/${programme.id}`}>Edit</Link>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!online || status.isPending}
              onClick={() => { if (window.confirm(`Stop “${programme.title}”? It stays on the record; start a new programme for the next stage.`)) void attempt(() => status.mutateAsync({ id: programme.id, patientId: patient.id, status: 'stopped' })); }}>Stop</button>
          </>
        ) : null}
      </div>
      {message ? (
        <p className="alert alert-info" role="status">
          {message}{' '}
          {message.includes('WhatsApp') ? <a className="btn btn-link" href={whatsAppLink(patient.phone, text)} target="_blank" rel="noreferrer">Open WhatsApp</a> : null}
        </p>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">Couldn't make the PDF. {error}</p> : null}
      {status.isError ? <p className="alert alert-error" role="alert">{friendlyError(status.error)}</p> : null}
    </article>
  );
}

export function ProgrammesSection({ patient, programmes }: { patient: Patient; programmes: HomeProgramme[] }) {
  const [showStopped, setShowStopped] = useState(false);
  const active = programmes.filter((p) => p.status === 'active');
  const stopped = programmes.filter((p) => p.status !== 'active');
  return (
    <section className="section">
      <div className="section-head">
        <h2>Home exercises</h2>
        <Link className="btn btn-link" to={`/patients/${patient.id}/programmes/new`}>+ Programme</Link>
      </div>
      {programmes.length === 0 ? (
        <EmptyState icon="person" title="No exercise programme yet">Build one from your exercise library with <strong>+ Programme</strong>, then send it to the patient as a PDF on WhatsApp.</EmptyState>
      ) : (
        <div className="plans">
          {active.map((p) => <ProgrammeCard key={p.id} programme={p} patient={patient} />)}
          {stopped.length ? (
            <>
              <button type="button" className="btn btn-link" aria-expanded={showStopped} onClick={() => setShowStopped((v) => !v)}>{showStopped ? 'Hide' : 'Show'} earlier programmes ({stopped.length})</button>
              {showStopped ? stopped.map((p) => <ProgrammeCard key={p.id} programme={p} patient={patient} />) : null}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
