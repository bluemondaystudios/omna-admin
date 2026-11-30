import { openActions, plansByDiscipline } from '../../lib/team';
import type { CaseConference, TreatmentPlan } from '../../lib/types';

function teamLine(plans: TreatmentPlan[], conferences: CaseConference[]): string {
  const d = plansByDiscipline(plans).length;
  const a = openActions(conferences).length;
  return `${d} discipline${d === 1 ? '' : 's'} with active plans · ${a} open action${a === 1 ? '' : 's'} · case conferences`;
}

import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { useClinicalRecord, useEncounters, usePatient, useSaveClinicalSummary } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime, todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { codeLabel } from '../../lib/icd10';
import { canSeeClinical } from '../../lib/roles';
import { ageSex, patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import type { ClinicalNote, ClinicalSummary } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { EmptyState } from '../../ui/EmptyState';
import { KIND_LABELS } from './VisitsSection';
import { TreatmentSection } from './TreatmentSection';
import { disciplineLabel } from '../../lib/disciplines';
import { ProgrammesSection } from '../exercises/ProgrammesSection';
import { LettersSection } from '../referrals/LettersSection';

function SummaryForm({ patientId, summary, onDone }: { patientId: string; summary: ClinicalSummary | null; onDone: () => void }) {
  const online = useOnline();
  const save = useSaveClinicalSummary();
  const [allergies, setAllergies] = useState(summary?.allergies ?? '');
  const [chronic, setChronic] = useState(summary?.chronic_conditions ?? '');
  const [meds, setMeds] = useState(summary?.current_medication ?? '');
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (await attempt(() => save.mutateAsync({ patientId, allergies, chronic_conditions: chronic, current_medication: meds }))) onDone();
    }}>
      <Field id="cs-allergies" label="Allergies" optional hint="Write “None known” once you've asked">
        <textarea id="cs-allergies" className="input" rows={2} value={allergies} onChange={(e) => setAllergies(e.target.value)} />
      </Field>
      <Field id="cs-chronic" label="Chronic conditions" optional>
        <textarea id="cs-chronic" className="input" rows={2} value={chronic} onChange={(e) => setChronic(e.target.value)} />
      </Field>
      <Field id="cs-meds" label="Current medication" optional>
        <textarea id="cs-meds" className="input" rows={3} value={meds} onChange={(e) => setMeds(e.target.value)} />
      </Field>
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>Save summary</button>
      <p className="muted small">Every change is kept in the change log.</p>
    </form>
  );
}

function Codes({ codes }: { codes: string[] }) {
  if (codes.length === 0) return null;
  return (
    <ul className="code-chips">
      {codes.map((c) => <li key={c} className="code-chip" style={{ paddingRight: 10 }}><strong>{c}</strong>{codeLabel(c) ? <span className="small"> {codeLabel(c)}</span> : null}</li>)}
    </ul>
  );
}

function NoteCard({ note, addenda, patientId, visitLabel }: { note: ClinicalNote; addenda: ClinicalNote[]; patientId: string; visitLabel?: string }) {
  const draft = !note.signed_at;
  return (
    <article className={`note${draft ? ' note-draft' : ''}`}>
      <div className="note-head">
        <strong>{formatDateTime(note.signed_at ?? note.created_at)}</strong>
        {draft ? <span className="pill pill-gold">Draft: only you can see it</span> : <span className="muted small">Signed by {note.author_name ?? 'unknown'}{disciplineLabel(note.author_discipline) ? ` · ${disciplineLabel(note.author_discipline)}` : ''}</span>}
      </div>
      {visitLabel ? <p className="muted small">{visitLabel}</p> : null}
      <Codes codes={note.icd10_codes} />
      <p className="note-body">{note.body || <span className="muted">(empty)</span>}</p>
      {addenda.map((a) => (
        <div key={a.id} className="addendum">
          <p className="small"><strong>Addendum</strong> · {formatDateTime(a.signed_at ?? a.created_at)} · {a.signed_at ? a.author_name : 'draft'}</p>
          <Codes codes={a.icd10_codes} />
          <p className="note-body">{a.body}</p>
          {!a.signed_at ? <Link className="btn btn-link" to={`/patients/${patientId}/notes/${a.id}`}>Continue draft addendum</Link> : null}
        </div>
      ))}
      <div className="note-actions">
        {draft ? (
          <Link className="btn btn-primary btn-sm" to={`/patients/${patientId}/notes/${note.id}`}>Continue draft</Link>
        ) : (
          <Link className="btn btn-secondary btn-sm" to={`/patients/${patientId}/notes/new?amends=${note.id}`}>Add addendum</Link>
        )}
      </div>
    </article>
  );
}

export function ClinicalRecordPage() {
  const { id } = useParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  const visits = useEncounters(id);
  const [editing, setEditing] = useState(false);
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">Couldn't open the clinical record. {friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data) return <div className="page" aria-busy="true" />;
  const p = patient.data;
  const { summary, notes } = record.data;
  const main = notes.filter((n) => !n.amends_note_id);
  const addendaOf = (nid: string) => notes.filter((n) => n.amends_note_id === nid).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const visitLabel = (vid: string | null) => {
    const v = vid ? visits.data?.find((x) => x.id === vid) : undefined;
    return v ? `Visit ${formatDateTime(v.seen_at)} · ${KIND_LABELS[v.kind]}${v.reason ? ` · ${v.reason}` : ''}` : undefined;
  };

  return (
    <div className="page">
      <PageHeader title={patientName(p)} back={`/patients/${p.id}`} sub={[p.file_no, ageSex(p, todayISO()), 'Clinical record'].filter(Boolean).join(' · ')}>
        <Link className="btn btn-primary btn-sm" to={`/patients/${p.id}/notes/new`}><Icon name="plus" size={20} /> Note</Link>
      </PageHeader>

      <Link to={`/patients/${p.id}/team`} className="card list-row team-link">
        <span className="list-icon"><Icon name="users" /></span>
        <span className="list-main wrap">
          <strong>Team view</strong>
          <span className="muted small">{teamLine(record.data.plans ?? [], record.data.conferences ?? [])}</span>
        </span>
        <Icon name="chevron" className="muted" />
      </Link>

      {summary?.allergies ? (
        <div className="allergy" role="note"><Icon name="alert" /> <span>Allergies: {summary.allergies}</span></div>
      ) : (
        <p className="alert alert-warn">Allergies not recorded yet. Ask the patient and add them to the summary.</p>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Summary</h2>
          <button type="button" className="btn btn-link" onClick={() => setEditing(true)}>Edit</button>
        </div>
        <dl className="details card">
          <div><dt>Chronic</dt><dd className="pre">{summary?.chronic_conditions ?? <span className="muted">None recorded</span>}</dd></div>
          <div><dt>Medication</dt><dd className="pre">{summary?.current_medication ?? <span className="muted">None recorded</span>}</dd></div>
        </dl>
      </section>

      <TreatmentSection patientId={p.id} patientReferrer={p.referrer_id ?? null} plans={record.data.plans ?? []} measures={record.data.measures ?? []} />

      <ProgrammesSection patient={p} programmes={record.data.programmes ?? []} />

      <LettersSection patientId={p.id} letters={record.data.letters ?? []} />

      <section className="section">
        <h2>Notes</h2>
        {main.length === 0 ? (
          <EmptyState icon="invoice" title="No notes yet">Write the first note with <strong>Note</strong>. Signed notes are permanent; corrections are added as addenda.</EmptyState>
        ) : (
          <div className="card">
            {main.map((n) => <NoteCard key={n.id} note={n} addenda={addendaOf(n.id)} patientId={p.id} visitLabel={visitLabel(n.encounter_id)} />)}
          </div>
        )}
      </section>

      <p className="muted small">Opening this record is logged with your name and the time.</p>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Clinical summary">
        {editing ? <SummaryForm patientId={p.id} summary={summary} onDone={() => setEditing(false)} /> : null}
      </Sheet>
    </div>
  );
}
