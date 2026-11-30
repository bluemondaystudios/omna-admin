import { useCallback, useEffect, useRef, useState } from 'react';
import { attempt } from '../../lib/attempt';
import { openDocumentUrl, reuploadDocument, usePatientDocuments, useUploadDocument } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import { documentKindLabel, kindsFor } from '../../lib/documentKinds';
import { canSeeClinical } from '../../lib/roles';
import { useOnline } from '../../lib/useOnline';
import type { DocumentKind, PatientDocument } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { Sheet } from '../../ui/Sheet';
import { Icon } from '../../ui/Icon';
import { Field } from '../../ui/Field';
import { EmptyState } from '../../ui/EmptyState';

function UploadForm({ patientId, onDone }: { patientId: string; onDone: () => void }) {
  const staff = useStaff();
  const online = useOnline();
  const upload = useUploadDocument();
  const kinds = kindsFor(canSeeClinical(staff));
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<DocumentKind>('medical_aid_card');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const pick = (f: File | undefined) => {
    if (f) setFile(f);
  };

  return (
    <form
      className="form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file) return;
        if (await attempt(() => upload.mutateAsync({ patientId, kind, title: title.trim() || documentKindLabel(kind), documentDate: date || null, file }))) onDone();
      }}
    >
      <div className="row-2">
        <button type="button" className="btn btn-secondary" onClick={() => camera.current?.click()}>
          <Icon name="camera" /> Take photo
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => picker.current?.click()}>
          <Icon name="download" /> Choose file
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <input ref={picker} type="file" accept="image/*,application/pdf" hidden data-testid="file-picker" onChange={(e) => pick(e.target.files?.[0])} />
      {file ? (
        <p className="alert alert-info">
          {file.type === 'application/pdf' ? 'PDF' : 'Photo'} ready: {file.name}
        </p>
      ) : (
        <p className="muted small">Photos are made smaller before they upload. PDFs up to 15 MB.</p>
      )}
      <Field id="d-kind" label="What is it?">
        <select id="d-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
          {kinds.map((k) => (
            <option key={k.kind} value={k.kind}>{k.label}</option>
          ))}
        </select>
      </Field>
      <Field id="d-title" label="Description" optional>
        <input id="d-title" className="input" placeholder={documentKindLabel(kind)} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field id="d-date" label="Date on the document" optional>
        <input id="d-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {upload.isError ? <p className="alert alert-error" role="alert">{friendlyError(upload.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || !file || upload.isPending}>
        {upload.isPending ? 'Uploading…' : 'Save document'}
      </button>
    </form>
  );
}

function Viewer({ doc, onClose }: { doc: PatientDocument; onClose: () => void }) {
  const [state, setState] = useState<{ url?: string | null; error?: string; busy?: boolean }>({});
  const retry = useRef<HTMLInputElement>(null);
  const isImage = doc.mime_type.startsWith('image/');

  const load = useCallback(async () => {
    setState({ busy: true });
    try {
      setState({ url: await openDocumentUrl(doc) });
    } catch (e) {
      setState({ error: friendlyError(e) });
    }
  }, [doc]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="form">
      <p className="muted small">
        {documentKindLabel(doc.kind)}
        {doc.document_date ? ` · ${formatDate(doc.document_date)}` : ''} · added {formatDate(doc.uploaded_at.slice(0, 10))}
      </p>
      {state.busy ? <p className="muted" role="status">Opening…</p> : null}
      {state.error ? <p className="alert alert-error">{state.error}</p> : null}
      {state.url === null ? (
        <>
          <p className="alert alert-warn">This file didn't finish uploading. Choose the same file again to complete it.</p>
          <input ref={retry} type="file" accept={doc.mime_type === 'application/pdf' ? 'application/pdf' : 'image/*'} hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setState({ busy: true });
              try {
                await reuploadDocument(doc, f);
                await load();
              } catch (err) {
                setState({ url: null, error: friendlyError(err) });
              }
            }} />
          <button type="button" className="btn btn-primary btn-block" onClick={() => retry.current?.click()}>Upload again</button>
        </>
      ) : null}
      {state.url && isImage ? <img className="doc-image" src={state.url} alt={doc.title} /> : null}
      {state.url && !isImage ? (
        <a className="btn btn-primary btn-block" href={state.url} target="_blank" rel="noopener noreferrer">Open PDF</a>
      ) : null}
      <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>Close</button>
    </div>
  );
}

export function DocumentsSection({ patientId }: { patientId: string }) {
  const staff = useStaff();
  const q = usePatientDocuments(patientId);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<PatientDocument | null>(null);

  return (
    <section className="section">
      <div className="section-head">
        <h2>Documents</h2>
        <button type="button" className="btn btn-link" onClick={() => setAdding(true)}>+ Add</button>
      </div>
      {q.isError ? <p className="alert alert-error">Couldn't load documents. {friendlyError(q.error)}</p> : null}
      {q.data && q.data.length === 0 ? (
        <EmptyState icon="idCard" title="No documents yet">
          Add a photo of their ID and medical aid card{canSeeClinical(staff) ? ', or lab results, referrals and scanned notes' : ''}.
        </EmptyState>
      ) : null}
      {q.data && q.data.length > 0 ? (
        <ul className="list card">
          {q.data.map((d) => (
            <li key={d.id}>
              <button type="button" className="list-row" onClick={() => setViewing(d)}>
                <span className="list-icon"><Icon name={d.mime_type === 'application/pdf' ? 'invoice' : 'camera'} /></span>
                <span className="list-main">
                  <strong>{d.title}</strong>
                  <span className="muted small">{documentKindLabel(d.kind)} · {formatDate((d.document_date ?? d.uploaded_at).slice(0, 10))}</span>
                </span>
                <Icon name="chevron" className="muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!canSeeClinical(staff) ? <p className="muted small">Clinical documents are only shown to clinicians.</p> : null}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add document">
        {adding ? <UploadForm patientId={patientId} onDone={() => setAdding(false)} /> : null}
      </Sheet>
      <Sheet open={viewing !== null} onClose={() => setViewing(null)} title={viewing?.title ?? 'Document'}>
        {viewing ? <Viewer key={viewing.id} doc={viewing} onClose={() => setViewing(null)} /> : null}
      </Sheet>
    </section>
  );
}
