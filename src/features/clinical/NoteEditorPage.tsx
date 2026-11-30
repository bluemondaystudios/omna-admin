import { useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { useClinicalRecord, useDeleteDraftNote, useEncounters, usePatient, useSaveNote } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import type { ClinicalNote, Encounter } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { Icd10Picker } from '../../ui/Icd10Picker';
import { KIND_LABELS } from './VisitsSection';

function Editor({ patientId, note, amends, visits, defaultVisit }: { patientId: string; note?: ClinicalNote; amends?: ClinicalNote; visits: Encounter[]; defaultVisit: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const save = useSaveNote();
  const del = useDeleteDraftNote();
  const [body, setBody] = useState(note?.body ?? '');
  const [codes, setCodes] = useState<string[]>(note?.icd10_codes ?? []);
  const [visit, setVisit] = useState(note?.encounter_id ?? defaultVisit);
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const back = `/patients/${patientId}/clinical`;

  const submit = async (sign: boolean) => {
    if (sign && !window.confirm('Sign this note? Signed notes are permanent: corrections can only be added as an addendum.')) return;
    await attempt(async () => {
      const saved = await save.mutateAsync({ noteId, patientId, encounterId: visit || null, body, icd10: codes, amendsNoteId: amends?.id ?? note?.amends_note_id ?? null, sign });
      setNoteId(saved.id);
      if (sign) navigate(back, { replace: true });
      else setSavedAt(new Date().toISOString());
    });
  };

  return (
    <form className="form has-action-bar" noValidate onSubmit={(e) => { e.preventDefault(); void submit(false); }}>
      {amends ? (
        <div className="original-note">
          <p className="small muted">Adding to the note signed {formatDateTime(amends.signed_at!)} by {amends.author_name}</p>
          <p className="note-body">{amends.body}</p>
        </div>
      ) : null}
      {!amends ? (
        <Field id="n-visit" label="Visit" optional>
          <select id="n-visit" className="input" value={visit} onChange={(e) => setVisit(e.target.value)}>
            <option value="">Not linked to a visit</option>
            {visits.map((v) => <option key={v.id} value={v.id}>{formatDateTime(v.seen_at)} · {KIND_LABELS[v.kind]}{v.reason ? ` · ${v.reason}` : ''}</option>)}
          </select>
        </Field>
      ) : null}
      <Field id="n-body" label={amends ? 'Addendum' : 'Note'}>
        <textarea id="n-body" className="input note-input" rows={12} autoFocus value={body} onChange={(e) => setBody(e.target.value)}
          placeholder={amends ? 'What needs adding or correcting, and why' : 'History, examination, assessment, plan'} />
      </Field>
      <Field id="n-icd" label="ICD-10 codes" optional hint="Needed later on medical aid invoices">
        <Icd10Picker id="n-icd" value={codes} onChange={setCodes} />
      </Field>
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      {savedAt && !save.isPending ? <p className="alert alert-info" role="status">Draft saved. Only you can see it until you sign it.</p> : null}
      {noteId && !amends ? (
        <button type="button" className="btn btn-link btn-danger-text" disabled={del.isPending} onClick={async () => {
          if (!window.confirm('Delete this draft? It has not been signed, so it can be deleted.')) return;
          if (await attempt(() => del.mutateAsync({ noteId, patientId }))) navigate(back, { replace: true });
        }}>Delete draft</button>
      ) : null}
      {del.isError ? <p className="alert alert-error">{friendlyError(del.error)}</p> : null}
      <ActionBar>
        <button type="submit" className="btn btn-secondary grow" disabled={!online || save.isPending}>Save draft</button>
        <button type="button" className="btn btn-primary grow" disabled={!online || save.isPending || !body.trim()} onClick={() => void submit(true)}>
          {save.isPending ? 'Saving…' : 'Sign note'}
        </button>
      </ActionBar>
    </form>
  );
}

export function NoteEditorPage() {
  const { id, noteId } = useParams();
  const [params] = useSearchParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  const visits = useEncounters(id);
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data || !visits.data) return <div className="page" aria-busy="true" />;

  const note = noteId ? record.data.notes.find((n) => n.id === noteId) : undefined;
  if (noteId && (!note || note.signed_at)) return <Navigate to={`/patients/${id}/clinical`} replace />;
  const amendsId = params.get('amends') ?? note?.amends_note_id ?? null;
  const amends = amendsId ? record.data.notes.find((n) => n.id === amendsId && n.signed_at) : undefined;
  // Default to the visit given in the link, else today's latest visit
  const todays = visits.data.find((v) => new Date(v.seen_at).toDateString() === new Date().toDateString());
  const defaultVisit = params.get('visit') ?? todays?.id ?? '';

  return (
    <div className="page">
      <PageHeader title={amends ? 'Addendum' : note ? 'Draft note' : 'New note'} back={`/patients/${id}/clinical`} sub={patientName(patient.data)} />
      <Editor patientId={patient.data.id} note={note} amends={amends} visits={visits.data} defaultVisit={defaultVisit} />
    </div>
  );
}
