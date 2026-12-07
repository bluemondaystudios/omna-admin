import { useState } from 'react';
import { Link } from 'react-router';
import { useAccounting, useEncounters, useSaveEncounter, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { canSeeClinical } from '../../lib/roles';
import type { Encounter, EncounterKind } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';

export const KIND_LABELS: Record<EncounterKind, string> = { in_person: 'At the clinic', home_visit: 'Home visit', virtual: 'Video call', telephonic: 'Phone call' };

function VisitForm({ patientId, visit, onDone }: { patientId: string; visit?: Encounter; onDone: () => void }) {
  const me = useStaff();
  const online = useOnline();
  const staff = useStaffList();
  const save = useSaveEncounter();
  const clinicians = (staff.data ?? []).filter((s) => s.role === 'clinician' && s.active);
  const myId = (staff.data ?? []).find((s) => s.is_me)?.user_id;
  const [kind, setKind] = useState<EncounterKind>(visit?.kind ?? 'home_visit');
  const [reason, setReason] = useState(visit?.reason ?? '');
  const [clinician, setClinician] = useState(visit?.clinician_id ?? (canSeeClinical(me) ? myId ?? '' : clinicians.length === 1 ? clinicians[0]!.user_id : ''));
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (await attempt(() => save.mutateAsync({ id: visit?.id, patient_id: patientId, kind, reason: reason.trim() || null, clinician_id: clinician || null }))) onDone();
    }}>
      <div className="segmented" role="radiogroup" aria-label="Type of visit" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        {(Object.keys(KIND_LABELS) as EncounterKind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`seg${kind === k ? ' is-active' : ''}`} onClick={() => setKind(k)}>{KIND_LABELS[k]}</button>
        ))}
      </div>
      <Field id="v-reason" label="Reason for the visit" optional hint="What the patient says, e.g. “follow-up: blood pressure”. Not the diagnosis.">
        <input id="v-reason" className="input" autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Field id="v-clin" label="Seen by" optional>
        <select id="v-clin" className="input" value={clinician} onChange={(e) => setClinician(e.target.value)}>
          <option value="">Not decided yet</option>
          {clinicians.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
        </select>
      </Field>
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{visit ? 'Save visit' : 'Start visit'}</button>
    </form>
  );
}

export function VisitsSection({ patientId }: { patientId: string }) {
  const me = useStaff();
  const q = useEncounters(patientId);
  const accounting = useAccounting();
  const staff = useStaffList();
  const [open, setOpen] = useState<Encounter | 'new' | null>(null);
  const name = (id: string | null) => (id ? staff.data?.find((s) => s.user_id === id)?.display_name : null);
  const visits = q.data ?? [];

  return (
    <section className="section">
      <div className="section-head">
        <h2>Visits</h2>
        <button type="button" className="btn btn-link" onClick={() => setOpen('new')}>+ Start visit</button>
      </div>
      {q.isError ? <p className="alert alert-error">Couldn't load visits. {friendlyError(q.error)}</p> : null}
      {q.data && visits.length === 0 ? <p className="muted small">No visits yet. Start one when the patient arrives or calls.</p> : null}
      {visits.length > 0 ? (
        <ul className="list card">
          {visits.slice(0, 5).map((v) => (
            <li key={v.id} className="row-with-action">
              <button type="button" className="list-row" onClick={() => setOpen(v)}>
                <span className="list-icon"><Icon name={v.kind === 'in_person' ? 'person' : v.kind === 'home_visit' ? 'home' : v.kind === 'virtual' ? 'chat' : 'phone'} /></span>
                <span className="list-main wrap">
                  <strong>{formatDateTime(v.seen_at)}</strong>
                  <span className="muted small">{[KIND_LABELS[v.kind], v.reason, name(v.clinician_id)].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
              <span className="row-buttons">
                {canSeeClinical(me) ? (
                  <Link className="btn btn-secondary btn-sm" to={`/patients/${patientId}/notes/new?visit=${v.id}`}>Note</Link>
                ) : null}
                {accounting ? <Link className="btn btn-secondary btn-sm" to={`/billing/new?patient=${patientId}&visit=${v.id}`}>Bill</Link> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {visits.length > 5 ? <p className="muted small">{visits.length - 5} earlier visits are in the clinical record.</p> : null}
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open === 'new' ? 'Start visit' : 'Visit'}>
        {open !== null ? <VisitForm key={open === 'new' ? 'new' : open.id} patientId={patientId} visit={open === 'new' ? undefined : open} onDone={() => setOpen(null)} /> : null}
      </Sheet>
    </section>
  );
}
