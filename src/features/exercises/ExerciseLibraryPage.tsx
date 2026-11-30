import { useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { useAddExercises, useExerciseImageUrl, useExercises, useSaveExercise } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { compressPhoto } from '../../lib/images';
import { attempt } from '../../lib/attempt';
import { canSeeClinical } from '../../lib/roles';
import { useOnline } from '../../lib/useOnline';
import { BODY_AREAS, bodyAreaLabel, doseText, FREQUENCIES, matchesExercise, STARTER_EXERCISES } from '../../lib/exercises';
import type { BodyArea, Exercise } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { EmptyState } from '../../ui/EmptyState';

/** Small picture of an exercise (or a placeholder) */
export function ExerciseThumb({ path, size = 44 }: { path: string | null; size?: number }) {
  const url = useExerciseImageUrl(path);
  if (path && url.data) return <img className="thumb" src={url.data} alt="" style={{ width: size, height: size }} />;
  return <span className="thumb thumb-empty" style={{ width: size, height: size }} aria-hidden="true"><Icon name="person" size={20} /></span>;
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));

function ExerciseForm({ exercise, existingNames, onDone }: { exercise?: Exercise; existingNames: string[]; onDone: () => void }) {
  const online = useOnline();
  const save = useSaveExercise();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(exercise?.name ?? '');
  const [area, setArea] = useState<BodyArea>(exercise?.body_area ?? 'general');
  const [instructions, setInstructions] = useState(exercise?.instructions ?? '');
  const [sets, setSets] = useState(exercise?.default_sets?.toString() ?? '');
  const [reps, setReps] = useState(exercise?.default_reps?.toString() ?? '');
  const [hold, setHold] = useState(exercise?.default_hold_seconds?.toString() ?? '');
  const [freq, setFreq] = useState(exercise?.default_frequency ?? '');
  const [active, setActive] = useState(exercise?.active ?? true);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useExerciseImageUrl(photo ? null : exercise?.image_path);

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const small = await compressPhoto(file);
      setPhoto(small);
      setPreview(URL.createObjectURL(small));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const n = name.trim();
      if (!n) return setError('Give the exercise a name.');
      if (existingNames.includes(n.toLowerCase()) && n.toLowerCase() !== exercise?.name.toLowerCase()) return setError('There is already an exercise with that name.');
      const values = { name: n, body_area: area, instructions: instructions.trim(), default_sets: num(sets), default_reps: num(reps), default_hold_seconds: num(hold), default_frequency: freq.trim() || null, active };
      if ([values.default_sets, values.default_reps, values.default_hold_seconds].some((v) => v !== null && (!Number.isInteger(v) || v < 1))) return setError('Sets, reps and hold must be whole numbers.');
      if ((values.default_sets ?? 0) > 20 || (values.default_reps ?? 0) > 200 || (values.default_hold_seconds ?? 0) > 600) return setError('That dose looks too high: at most 20 sets, 200 reps, or a 600-second hold.');
      setError(null);
      if (await attempt(() => save.mutateAsync({ id: exercise?.id, values, photo }))) onDone();
    }}>
      <Field id="ex-name" label="Name">
        <input id="ex-name" className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="ex-area" label="Body area">
        <select id="ex-area" className="input" value={area} onChange={(e) => setArea(e.target.value as BodyArea)}>
          {BODY_AREAS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
      </Field>
      <Field id="ex-instr" label="Instructions for the patient" optional hint="Plain words, as the patient will read them on the PDF">
        <textarea id="ex-instr" className="input" rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </Field>
      <div className="row-3">
        <Field id="ex-sets" label="Sets"><input id="ex-sets" className="input" inputMode="numeric" value={sets} onChange={(e) => setSets(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field id="ex-reps" label="Reps"><input id="ex-reps" className="input" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field id="ex-hold" label="Hold (s)"><input id="ex-hold" className="input" inputMode="numeric" value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <Field id="ex-freq" label="How often" optional>
        <input id="ex-freq" className="input" list="ex-frequencies" autoComplete="off" value={freq} onChange={(e) => setFreq(e.target.value)} />
        <datalist id="ex-frequencies">{FREQUENCIES.map((f) => <option key={f} value={f} />)}</datalist>
      </Field>

      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(ev) => void onPhoto(ev.target.files?.[0])} />
      <div className="exercise-picture">
        {preview || current.data ? <img src={preview ?? current.data ?? undefined} alt="Exercise picture" /> : <span className="muted small">No picture</span>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
          <Icon name="camera" size={20} /> {preview || exercise?.image_path ? 'Change picture' : 'Add a picture'}
        </button>
      </div>
      <p className="muted small">Pictures appear on the patient's PDF. Use your own drawings or photos (not pictures copied from the internet).</p>

      {exercise ? (
        <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> In use (untick to retire it from the picker; it stays on programmes already given)</label>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save the exercise. {/exercises_name_key/.test(String(save.error?.message)) ? 'There is already an exercise with that name.' : friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{save.isPending ? 'Saving…' : exercise ? 'Save changes' : 'Add exercise'}</button>
    </form>
  );
}

export function ExerciseLibraryPage() {
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const online = useOnline();
  const list = useExercises(allowed);
  const addMany = useAddExercises();
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<BodyArea | 'all'>('all');
  const [showRetired, setShowRetired] = useState(false);
  const [sheet, setSheet] = useState<null | { exercise?: Exercise }>(null);
  const all = useMemo(() => list.data ?? [], [list.data]);
  const names = useMemo(() => all.map((e) => e.name.toLowerCase()), [all]);
  if (!allowed) return <Navigate to="/more" replace />;

  const shown = all.filter((e) => (showRetired || e.active) && (area === 'all' || e.body_area === area) && matchesExercise(e, query));
  const retiredCount = all.filter((e) => !e.active).length;
  const missingStarters = STARTER_EXERCISES.filter((s) => !names.includes(s.name.toLowerCase()));

  return (
    <div className="page">
      <PageHeader title="Exercise library" back="/more" sub={list.data ? `${all.filter((e) => e.active).length} exercises` : undefined}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet({})}><Icon name="plus" size={20} /> Exercise</button>
      </PageHeader>

      {list.isError ? <p className="alert alert-error">Couldn't load the library. {friendlyError(list.error)}</p> : null}
      {list.data && all.length === 0 ? (
        <EmptyState icon="person" title="No exercises yet">
          Add your own with <strong>Exercise</strong>, or start with {STARTER_EXERCISES.length} common ones (chin tucks, bridges, calf raises…) and edit them to suit how you teach them.
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-secondary" disabled={!online || addMany.isPending}
              onClick={() => void attempt(() => addMany.mutateAsync(missingStarters))}>Add the starter list</button>
          </div>
        </EmptyState>
      ) : null}
      {addMany.isError ? <p className="alert alert-error" role="alert">{friendlyError(addMany.error)}</p> : null}

      {all.length > 0 ? (
        <>
          <input className="input search" type="search" placeholder="Search exercises" aria-label="Search exercises" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips" role="group" aria-label="Filter by body area">
            {[{ value: 'all' as const, label: 'All' }, ...BODY_AREAS.filter((a) => all.some((e) => e.body_area === a.value))].map((a) => (
              <button key={a.value} type="button" className={`chip${area === a.value ? ' is-active' : ''}`} aria-pressed={area === a.value} onClick={() => setArea(a.value)}>{a.label}</button>
            ))}
          </div>
          {shown.length === 0 ? <p className="muted">No exercises match.</p> : (
            <ul className="list card">
              {shown.map((e) => (
                <li key={e.id}>
                  <button type="button" className="list-row" onClick={() => setSheet({ exercise: e })}>
                    <ExerciseThumb path={e.image_path} />
                    <span className="list-main">
                      <strong className={e.active ? undefined : 'struck'}>{e.name}</strong>
                      <span className="muted small">{[bodyAreaLabel(e.body_area), doseText({ sets: e.default_sets, reps: e.default_reps, hold_seconds: e.default_hold_seconds, frequency: e.default_frequency }), e.active ? '' : 'retired'].filter(Boolean).join(' · ')}</span>
                    </span>
                    <Icon name="chevron" className="muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {retiredCount ? (
            <button type="button" className="btn btn-link" onClick={() => setShowRetired((v) => !v)}>{showRetired ? 'Hide' : 'Show'} retired exercises ({retiredCount})</button>
          ) : null}
        </>
      ) : null}

      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet?.exercise ? 'Edit exercise' : 'New exercise'}>
        {sheet ? <ExerciseForm key={sheet.exercise?.id ?? 'new'} exercise={sheet.exercise} existingNames={names} onDone={() => setSheet(null)} /> : null}
      </Sheet>
    </div>
  );
}
