import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { importIcd10, useSettings } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { readMitFile, type MitResult } from '../../lib/mit';
import { useOnline } from '../../lib/useOnline';

/** Admins import the ICD-10 Master Industry Table published by the National Department of Health. */
export function Icd10Import() {
  const online = useOnline();
  const qc = useQueryClient();
  const settings = useSettings();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<MitResult | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const s = settings.data;

  return (
    <fieldset className="fieldset card">
      <legend>ICD-10 codes</legend>
      <p className="muted small">
        {s?.icd10_imported_at
          ? `Using the list imported ${formatDateTime(s.icd10_imported_at)}${s.icd10_source ? ` (${s.icd10_source})` : ''}. Medical aid invoices are checked against it.`
          : 'Using a short starter list of common codes. Import the official list so medical aid invoices are checked before you send them.'}
      </p>
      <ol className="steps small">
        <li>Download the ICD-10 Master Industry Table (CSV or Excel) from the National Department of Health website (health.gov.za, search “ICD-10 Master Industry Table”).</li>
        <li>Choose the file here. It's read on this device, then uploaded.</li>
      </ol>
      <input ref={input} type="file" accept=".csv,.xlsx,.txt" hidden data-testid="mit-file" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setFile(f); setParsed(null); setError(null); setDone(null);
        try {
          setParsed(await readMitFile(f));
        } catch (err) {
          setError(friendlyError(err));
        }
      }} />
      <button type="button" className="btn btn-secondary" onClick={() => input.current?.click()}>Choose ICD-10 file</button>
      {parsed && file ? (
        <div className="alert alert-info">
          Found <strong>{parsed.rows.length.toLocaleString('en-ZA')}</strong> codes in {file.name}
          {parsed.skipped > 0 ? ` (${parsed.skipped.toLocaleString('en-ZA')} rows skipped: headings or blanks)` : ''}.
          {' '}{parsed.rows.filter((r) => !r.valid_clinical).length.toLocaleString('en-ZA')} are marked not valid for claims.
          {!parsed.columns.clinical ? ' This file has no “valid for clinical use” column, so every code will be accepted.' : ''}
        </div>
      ) : null}
      {parsed && file ? (
        <button type="button" className="btn btn-primary" disabled={!online || progress !== null} onClick={async () => {
          setError(null);
          try {
            setProgress('Starting…');
            const n = await importIcd10(parsed.rows, file.name, (d, t) => setProgress(`Uploading ${Math.round((d / t) * 100)}%`));
            setDone(n);
            setParsed(null);
            void qc.invalidateQueries({ queryKey: ['settings'] });
            void qc.invalidateQueries({ queryKey: ['icd10'] });
          } catch (err) {
            setError(friendlyError(err));
          } finally {
            setProgress(null);
          }
        }}>{progress ?? `Replace the list with these ${parsed.rows.length.toLocaleString('en-ZA')} codes`}</button>
      ) : null}
      {done !== null ? <p className="alert alert-info" role="status">Imported {done.toLocaleString('en-ZA')} codes.</p> : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
    </fieldset>
  );
}
