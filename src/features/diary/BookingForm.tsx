import { useMemo, useState } from 'react';
import { useAppointments, usePatient, usePatientSearch, useSaveAppointment, useSettings, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { DURATIONS, SOURCE_LABEL, clashes, dateOf, localToIso, shiftDate, timeOf, type BookingSource } from '../../lib/diary';
import { attempt } from '../../lib/attempt';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import type { Appointment, EncounterKind } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { Field } from '../../ui/Field';
import { KIND_LABELS } from '../clinical/VisitsSection';

export interface BookingDefaults {
  date: string;
  time?: string;
  patientId?: string;
}

export function BookingForm({ appointment, defaults, onDone }: { appointment?: Appointment; defaults: BookingDefaults; onDone: (id: string) => void }) {
  const online = useOnline();
  const me = useStaff();
  const settings = useSettings();
  const staff = useStaffList();
  const save = useSaveAppointment();
  const clinicians = (staff.data ?? []).filter((s) => s.role === 'clinician' && s.active);
  const myId = (staff.data ?? []).find((s) => s.is_me)?.user_id;
  const slot = settings.data?.slot_minutes ?? 60;

  const [patientId, setPatientId] = useState<string | null>(appointment?.patient_id ?? defaults.patientId ?? null);
  const [caller, setCaller] = useState(!appointment?.patient_id && !!appointment?.caller_name);
  const [callerName, setCallerName] = useState(appointment?.caller_name ?? '');
  const [callerPhone, setCallerPhone] = useState(appointment?.caller_phone ?? '');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState(appointment ? dateOf(appointment.starts_at) : defaults.date);
  const [time, setTime] = useState(appointment ? timeOf(appointment.starts_at) : defaults.time ?? '');
  const [duration, setDuration] = useState(appointment?.duration_minutes ?? slot);
  const [kind, setKind] = useState<EncounterKind>(appointment?.kind ?? 'home_visit');
  const [clinician, setClinician] = useState(appointment?.clinician_id ?? (me?.role === 'clinician' ? myId ?? '' : clinicians.length === 1 ? clinicians[0]!.user_id : ''));
  const [reason, setReason] = useState(appointment?.reason ?? '');
  const [source, setSource] = useState<BookingSource>(appointment?.source ?? 'phone');
  const [notes, setNotes] = useState(appointment?.notes ?? '');
  const [visitAddress, setVisitAddress] = useState(appointment?.visit_address ?? '');
  const [error, setError] = useState<string | null>(null);

  const patient = usePatient(patientId ?? undefined);
  const results = usePatientSearch(search, { limit: 6 });
  const day = useAppointments(localToIso(date || defaults.date, '00:00'), localToIso(shiftDate(date || defaults.date, 1), '00:00'));
  const startsAt = date && /^\d{2}:\d{2}$/.test(time) ? localToIso(date, time) : null;
  const clash = useMemo(
    () => (startsAt ? clashes({ id: appointment?.id, starts_at: startsAt, duration_minutes: duration, clinician_id: clinician || null, status: 'booked' }, day.data ?? []) : []),
    [startsAt, duration, clinician, day.data, appointment?.id],
  );

  async function submit() {
    setError(null);
    if (!startsAt) return setError('Choose the date and time.');
    if (!caller && !patientId) return setError('Choose the patient, or book a new caller.');
    if (caller && !callerName.trim()) return setError("Enter the caller's name.");
    let id = '';
    const ok = await attempt(async () => {
      id = await save.mutateAsync({
        id: appointment?.id, starts_at: startsAt, duration_minutes: duration, kind, clinician_id: clinician || null, reason: reason.trim() || null,
        source, notes: notes.trim() || null, visit_address: kind === 'home_visit' ? visitAddress.trim() || null : null,
        patient_id: caller ? null : patientId, caller_name: caller ? callerName.trim() : null, caller_phone: caller ? callerPhone.trim() || null : null,
        ...(appointment ? {} : { status: 'booked' as const }),
      });
    });
    if (ok) onDone(id);
  }

  return (
    <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {!caller ? (
        patientId && patient.data ? (
          <div className="card list-row static">
            <span className="list-main"><strong>{patientName(patient.data)}</strong><span className="muted small">{[patient.data.file_no, patient.data.phone].filter(Boolean).join(' · ')}</span></span>
            {!appointment?.encounter_id ? <button type="button" className="btn btn-link" onClick={() => setPatientId(null)}>Change</button> : null}
          </div>
        ) : (
          <>
            <Field id="bk-patient" label="Patient">
              <input id="bk-patient" className="input" type="search" placeholder="Name, file no., ID or phone" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
            </Field>
            {search.trim() && results.data ? (
              <ul className="list card">
                {results.data.map((p) => (
                  <li key={p.id}><button type="button" className="list-row" onClick={() => { setPatientId(p.id); setSearch(''); }}>
                    <span className="list-main"><strong>{patientName(p)}</strong><span className="muted small">{[p.file_no, p.phone].filter(Boolean).join(' · ')}</span></span>
                  </button></li>
                ))}
                {results.data.length === 0 ? <li className="list-row static muted small">No patient matches.</li> : null}
              </ul>
            ) : null}
            <button type="button" className="btn btn-link" onClick={() => { setCaller(true); setCallerName(search); }}>Not registered yet? Book as a new caller</button>
          </>
        )
      ) : (
        <>
          <div className="row-2">
            <Field id="bk-caller" label="Caller's name"><input id="bk-caller" className="input" autoComplete="off" value={callerName} onChange={(e) => setCallerName(e.target.value)} /></Field>
            <Field id="bk-caller-phone" label="Phone" optional><input id="bk-caller-phone" className="input" type="tel" inputMode="tel" autoComplete="off" value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} /></Field>
          </div>
          <p className="muted small">Register them as a patient when they arrive.</p>
          <button type="button" className="btn btn-link" onClick={() => setCaller(false)}>Choose a registered patient instead</button>
        </>
      )}

      <div className="row-2">
        <Field id="bk-date" label="Date"><input id="bk-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field id="bk-time" label="Time"><input id="bk-time" className="input" type="time" step={slot * 60} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
      <div className="row-2">
        <Field id="bk-duration" label="Length">
          <select id="bk-duration" className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {[...new Set([...DURATIONS, duration])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} minutes</option>)}
          </select>
        </Field>
        <Field id="bk-clinician" label="With" optional>
          <select id="bk-clinician" className="input" value={clinician} onChange={(e) => setClinician(e.target.value)}>
            <option value="">Anyone</option>
            {clinicians.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
          </select>
        </Field>
      </div>
      <div className="segmented" role="radiogroup" aria-label="Type of appointment" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        {(Object.keys(KIND_LABELS) as EncounterKind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`seg${kind === k ? ' is-active' : ''}`} onClick={() => setKind(k)}>{KIND_LABELS[k]}</button>
        ))}
      </div>
      {kind === 'home_visit' ? (
        <Field id="bk-address" label="Visit address" optional hint="Leave empty to use the patient's home address. Fill in for a care home, a relative's house, or a caller.">
          <textarea id="bk-address" className="input" rows={2} value={visitAddress} onChange={(e) => setVisitAddress(e.target.value)} />
        </Field>
      ) : null}
      <Field id="bk-reason" label="Reason" optional hint="What the patient said, e.g. “repeat script”">
        <input id="bk-reason" className="input" autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="row-2">
        <Field id="bk-source" label="Booked by">
          <select id="bk-source" className="input" value={source} onChange={(e) => setSource(e.target.value as BookingSource)}>
            {(Object.keys(SOURCE_LABEL) as BookingSource[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>
        </Field>
        <Field id="bk-notes" label="Note" optional><input id="bk-notes" className="input" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {clash.length > 0 ? (
        <p className="alert alert-warn" role="status">
          This overlaps {clash.length === 1 ? 'another booking' : `${clash.length} other bookings`} with the same clinician at {clash.map((c) => timeOf(c.starts_at)).join(', ')}. You can still book it.
        </p>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{appointment ? 'Save booking' : 'Book appointment'}</button>
    </form>
  );
}
