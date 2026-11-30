import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useClinicalRecord, useExercises, usePatient, useSaveProgramme } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import { bodyAreaLabel, doseText, FREQUENCIES, itemFromExercise, matchesExercise } from '../../lib/exercises';
import type { HomeProgramme, ProgrammeItem, TreatmentPlan } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { Sheet } from '../../ui/Sheet';
import { Icon } from '../../ui/Icon';
import { ActionBar } from '../../ui/ActionBar';
import { ExerciseThumb } from './ExerciseLibraryPage';

const toNum = (s: string) => (s.trim() === '' ? null : Number(s));

function ExercisePicker({ chosen, onPick, onCustom }: { chosen: string[]; onPick: (i: ProgrammeItem) => void; onCustom: (name: string) => void }) {
  const lib = useExercises();
  const [q, setQ] = useState('');
  const shown = (lib.data ?? []).filter((e) => e.active && matchesExercise(e, q));
  return (
    <div className="form">
      <input className="input search" type="search" autoFocus placeholder="Search the library" aria-label="Search the library" value={q} onChange={(e) => setQ(e.target.value)} />
      {lib.isError ? <p className="alert alert-error">{friendlyError(lib.error)}</p> : null}
      {lib.data && lib.data.length === 0 ? <p className="muted">The library is empty. Add exercises under More → Exercise library, or add a one-off exercise below.</p> : null}
      <ul className="list picker-list">
        {shown.slice(0, 40).map((e) => (
          <li key={e.id}>
            <button type="button" className="list-row" onClick={() => onPick(itemFromExercise(e))}>
              <ExerciseThumb path={e.image_path} />
              <span className="list-main">
                <strong>{e.name}</strong>
                <span className="muted small">{bodyAreaLabel(e.body_area)}{chosen.includes(e.id) ? ' · already in this programme' : ''}</span>
              </span>
              <Icon name="plus" className="muted" />
            </button>
          </li>
        ))}
      </ul>
      {q.trim() ? (
        <button type="button" className="btn btn-secondary" onClick={() => onCustom(q.trim())}>Add “{q.trim()}” as a one-off exercise</button>
      ) : null}
    </div>
  );
}

function ItemCard({ item, index, count, onChange, onMove, onRemove }: {
  item: ProgrammeItem; index: number; count: number;
  onChange: (patch: Partial<ProgrammeItem>) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(!item.exercise_id && !item.instructions);
  const n = index + 1;
  return (
    <article className="line-card card programme-item">
      <div className="programme-item-head">
        <ExerciseThumb path={item.image_path} size={52} />
        <div className="list-main">
          <strong>{n}. {item.name}</strong>
          <span className="muted small">{doseText(item) || 'No dose set yet'}</span>
        </div>
        <div className="row-buttons">
          <button type="button" className="icon-btn" aria-label={`Move ${item.name} up`} disabled={index === 0} onClick={() => onMove(-1)}><Icon name="chevron" size={20} style={{ transform: 'rotate(-90deg)' }} /></button>
          <button type="button" className="icon-btn" aria-label={`Move ${item.name} down`} disabled={index === count - 1} onClick={() => onMove(1)}><Icon name="chevron" size={20} style={{ transform: 'rotate(90deg)' }} /></button>
          <button type="button" className="icon-btn" aria-label={`Remove ${item.name}`} onClick={onRemove}><Icon name="close" size={20} /></button>
        </div>
      </div>
      <div className="row-3">
        <Field id={`it-sets-${n}`} label="Sets"><input id={`it-sets-${n}`} className="input" inputMode="numeric" value={item.sets ?? ''} onChange={(e) => onChange({ sets: toNum(e.target.value.replace(/\D/g, '')) })} /></Field>
        <Field id={`it-reps-${n}`} label="Reps"><input id={`it-reps-${n}`} className="input" inputMode="numeric" value={item.reps ?? ''} onChange={(e) => onChange({ reps: toNum(e.target.value.replace(/\D/g, '')) })} /></Field>
        <Field id={`it-hold-${n}`} label="Hold (s)"><input id={`it-hold-${n}`} className="input" inputMode="numeric" value={item.hold_seconds ?? ''} onChange={(e) => onChange({ hold_seconds: toNum(e.target.value.replace(/\D/g, '')) })} /></Field>
      </div>
      <Field id={`it-freq-${n}`} label="How often" optional>
        <input id={`it-freq-${n}`} className="input" list="it-frequencies" autoComplete="off" value={item.frequency ?? ''} onChange={(e) => onChange({ frequency: e.target.value || null })} />
      </Field>
      <Field id={`it-notes-${n}`} label="Note for this patient" optional hint="E.g. “Only to 90° for now”">
        <input id={`it-notes-${n}`} className="input" autoComplete="off" value={item.notes ?? ''} onChange={(e) => onChange({ notes: e.target.value || null })} />
      </Field>
      {open ? (
        <Field id={`it-instr-${n}`} label="Instructions" optional hint="Changing them here affects this patient only">
          <textarea id={`it-instr-${n}`} className="input" rows={3} value={item.instructions} onChange={(e) => onChange({ instructions: e.target.value })} />
        </Field>
      ) : (
        <button type="button" className="btn btn-link" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Edit instructions for this patient</button>
      )}
    </article>
  );
}

export function validateItems(items: ProgrammeItem[]): string | null {
  if (items.length === 0) return 'Add at least one exercise.';
  if (items.length > 30) return 'A programme can have at most 30 exercises.';
  for (const i of items) {
    if ((i.sets ?? 1) < 1 || (i.sets ?? 0) > 20) return `${i.name}: sets should be from 1 to 20.`;
    if ((i.reps ?? 1) < 1 || (i.reps ?? 0) > 200) return `${i.name}: reps should be from 1 to 200.`;
    if ((i.hold_seconds ?? 1) < 1 || (i.hold_seconds ?? 0) > 600) return `${i.name}: hold should be from 1 to 600 seconds.`;
  }
  return null;
}

function Editor({ patientId, programme, plans }: { patientId: string; programme?: HomeProgramme; plans: TreatmentPlan[] }) {
  const navigate = useNavigate();
  const online = useOnline();
  const save = useSaveProgramme();
  const activePlan = plans.find((p) => p.status === 'active');
  const [title, setTitle] = useState(programme?.title ?? (activePlan ? `${activePlan.condition}: home exercises` : 'Home exercises'));
  const [planId, setPlanId] = useState(programme ? programme.plan_id ?? '' : activePlan?.id ?? '');
  const [notes, setNotes] = useState(programme?.notes ?? '');
  const [items, setItems] = useState<ProgrammeItem[]>(programme?.items.map(({ id: _id, position: _p, ...rest }) => rest) ?? []);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = `/patients/${patientId}/clinical`;

  const update = (i: number, patch: Partial<ProgrammeItem>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, dir: -1 | 1) => setItems((xs) => {
    const ys = [...xs];
    const [x] = ys.splice(i, 1);
    ys.splice(i + dir, 0, x!);
    return ys;
  });

  return (
    <form className="form has-action-bar" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!title.trim()) return setError('Give the programme a title.');
      const err = validateItems(items);
      setError(err);
      if (err) return;
      if (await attempt(() => save.mutateAsync({ id: programme?.id ?? null, patientId, planId: planId || null, title, notes, items }))) navigate(back);
    }}>
      <fieldset className="fieldset card">
        <legend>Programme</legend>
        <Field id="hp-title" label="Title">
          <input id="hp-title" className="input" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {plans.length ? (
          <Field id="hp-plan" label="Treatment plan" optional>
            <select id="hp-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">Not linked</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.condition}</option>)}
            </select>
          </Field>
        ) : null}
        <Field id="hp-notes" label="General advice" optional hint="Printed at the top, e.g. “Ice for 10 minutes after if sore”">
          <textarea id="hp-notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </fieldset>

      <datalist id="it-frequencies">{FREQUENCIES.map((f) => <option key={f} value={f} />)}</datalist>
      <section className="section">
        <h2>Exercises ({items.length})</h2>
        {items.map((it, i) => (
          <ItemCard key={`${it.exercise_id ?? it.name}-${i}`} item={it} index={i} count={items.length}
            onChange={(p) => update(i, p)} onMove={(d) => move(i, d)} onRemove={() => setItems((xs) => xs.filter((_, j) => j !== i))} />
        ))}
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setPicking(true)}><Icon name="plus" size={20} /> Add exercise</button>
      </section>

      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save the programme. {friendlyError(save.error)}</p> : null}
      <ActionBar>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(back)}>Cancel</button>
        <button type="submit" className="btn btn-primary grow" disabled={!online || save.isPending}>{save.isPending ? 'Saving…' : 'Save programme'}</button>
      </ActionBar>

      <Sheet open={picking} onClose={() => setPicking(false)} title="Add exercise">
        {picking ? (
          <ExercisePicker
            chosen={items.map((i) => i.exercise_id).filter((x): x is string => !!x)}
            onPick={(i) => { setItems((xs) => [...xs, i]); setPicking(false); setError(null); }}
            onCustom={(name) => { setItems((xs) => [...xs, { exercise_id: null, name, instructions: '', image_path: null, sets: null, reps: null, hold_seconds: null, frequency: null, notes: null }]); setPicking(false); setError(null); }}
          />
        ) : null}
      </Sheet>
    </form>
  );
}

export function ProgrammeEditorPage() {
  const { id, programmeId } = useParams();
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const patient = usePatient(id);
  const record = useClinicalRecord(id, allowed);
  if (!allowed) return <Navigate to={`/patients/${id}`} replace />;
  if (patient.isError || record.isError) return <p className="alert alert-error">{friendlyError(patient.error ?? record.error)}</p>;
  if (!patient.data || !record.data) return <div className="page" aria-busy="true" />;
  const programme = programmeId ? (record.data.programmes ?? []).find((p) => p.id === programmeId) : undefined;
  if (programmeId && (!programme || programme.status !== 'active')) return <Navigate to={`/patients/${id}/clinical`} replace />;
  return (
    <div className="page">
      <PageHeader title={programme ? 'Edit exercise programme' : 'New exercise programme'} back={`/patients/${id}/clinical`} sub={patientName(patient.data)} />
      <Editor patientId={patient.data.id} programme={programme} plans={record.data.plans ?? []} />
    </div>
  );
}
