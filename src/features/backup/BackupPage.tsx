import { useState } from 'react';
import { Navigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSettings } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate } from '../../lib/dates';
import { backupDue, daysSinceBackup } from '../../lib/backupReminder';
import { canSeeClinical } from '../../lib/roles';
import type { ExportOutcome } from '../../lib/export/run';
import type { ZipProgress } from '../../lib/export/zip';
import { useOnline } from '../../lib/useOnline';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Icon } from '../../ui/Icon';
import { ExportProgress, formatBytes } from '../../ui/ExportProgress';

export function BackupPage() {
  const online = useOnline();
  const qc = useQueryClient();
  const staff = useStaff();
  const settings = useSettings();
  const last = settings.data?.last_backup_at ?? null;
  const days = daysSinceBackup(last);
  const clinical = canSeeClinical(staff);
  const [documents, setDocuments] = useState(false);
  const [progress, setProgress] = useState<ZipProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<ExportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!staff?.is_admin) return <Navigate to="/more" replace />;

  async function backup() {
    setRunning(true); setProgress(null); setOutcome(null); setError(null);
    try {
      const { runBackup } = await import('../../lib/export/run');
      setOutcome(await runBackup(__APP_VERSION__, documents, setProgress));
      await qc.invalidateQueries({ queryKey: ['settings'] });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Backup" back="/more" />
      <div className={`card backup-status${settings.data && backupDue(last) ? ' is-due' : ''}`}>
        <span className="tile-label">Last backup</span>
        <strong className="backup-when">{!settings.data ? '—' : last ? formatDate(last.slice(0, 10)) : 'Never'}</strong>
        {days !== null ? <span className="muted small">{days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`}</span> : null}
      </div>

      <section className="section card export-card">
        <h2>Download everything</h2>
        <p className="muted">
          One ZIP with all the records: patients, medical aid, visits, invoices, claims, payments, expenses, the change log and the access log, every receipt photo and every invoice as a PDF.
        </p>
        <p className={`alert ${clinical ? 'alert-info' : 'alert-warn'}`}>
          {clinical
            ? 'You are a clinician, so this backup also includes the clinical summaries and every signed note. Making it is recorded in the access log.'
            : 'Clinical notes are left out: only a clinician who is an admin can back them up. Ask a clinical director to make the full backup.'}
        </p>
        <label className="check">
          <input type="checkbox" checked={documents} onChange={(e) => setDocuments(e.target.checked)} />
          Include patient documents{clinical ? '' : ' (ID and medical aid cards only)'}. This can make the file large.
        </label>
        {running ? <ExportProgress progress={progress} preparing={!progress} /> : null}
        {outcome ? (
          <p className="alert alert-info" role="status">
            Saved <strong>{outcome.fileName}</strong> ({formatBytes(outcome.sizeBytes)}) to your downloads. Move it to an encrypted drive or a locked computer, not a shared folder, email or WhatsApp.
          </p>
        ) : null}
        {error ? <p className="alert alert-error">The backup didn't finish. {error}</p> : null}
        <button type="button" className="btn btn-primary btn-block" disabled={!online || running} onClick={() => void backup()}>
          <Icon name="download" size={20} /> {running ? 'Backing up…' : 'Download everything'}
        </button>
      </section>

      <section className="section">
        <h2>Why this matters</h2>
        <ul className="plain-list muted">
          <li>The free Supabase plan doesn't keep backups you can download or restore. This file is the practice's own copy of everything.</li>
          <li>The free plan also pauses a project after about a week with nobody using it. Everyday use prevents that; a paused project can be restored from the Supabase dashboard.</li>
          <li>Patient records must be kept for years (generally at least 6 after the last visit), and SARS can ask for 5 years of records.</li>
          <li>Do it once a month. Today reminds admins when it's been more than 30 days.</li>
        </ul>
      </section>
    </div>
  );
}
