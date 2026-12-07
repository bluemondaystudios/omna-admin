import { useState } from 'react';
import { Link } from 'react-router';
import { useAccounting, useCheckIn, useDeleteAppointment, useSaveAppointment, useSettings, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, dateOf, dayLabel, reminderText, timeOf, type AppointmentStatus } from '../../lib/diary';
import { whatsAppLink } from '../../lib/whatsapp';
import { attempt } from '../../lib/attempt';
import { patientName } from '../../lib/patientDisplay';
import { canSeeClinical } from '../../lib/roles';
import { useOnline } from '../../lib/useOnline';
import type { Appointment } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { Icon } from '../../ui/Icon';
import { KIND_LABELS } from '../clinical/VisitsSection';
import { BookingForm } from './BookingForm';

/** Who is coming: the registered patient, or the caller's name. */
export function whoLabel(a: Appointment): string {
  return a.patients ? patientName(a.patients) : `${a.caller_name ?? 'Unknown caller'} (not registered)`;
}

export function registerLink(a: Appointment): string {
  const [first, ...rest] = (a.caller_name ?? '').trim().split(/\s+/);
  const q = new URLSearchParams({ appointment: a.id, first: first ?? '', last: rest.join(' '), phone: a.caller_phone ?? '', date: dateOf(a.starts_at) });
  return `/patients/new?${q.toString()}`;
}

export function AppointmentDetail({ appointment: a, onClose }: { appointment: Appointment; onClose: () => void }) {
  const online = useOnline();
  const me = useStaff();
  const settings = useSettings();
  const accounting = useAccounting();
  const staff = useStaffList();
  const checkIn = useCheckIn();
  const save = useSaveAppointment();
  const del = useDeleteAppointment();
  const [editing, setEditing] = useState(false);
  const clinicianName = a.clinician_id ? staff.data?.find((s) => s.user_id === a.clinician_id)?.display_name : null;
  const phone = a.patients?.phone ?? a.caller_phone;
  const firstName = a.patients ? a.patients.preferred_name || a.patients.first_name : (a.caller_name ?? '').split(' ')[0] ?? '';
  const setStatus = (status: AppointmentStatus) => void attempt(async () => { await save.mutateAsync({ id: a.id, status }); onClose(); });
  const future = new Date(a.starts_at).getTime() > Date.now();

  if (editing) return <BookingForm appointment={a} defaults={{ date: dateOf(a.starts_at) }} onDone={() => setEditing(false)} />;

  return (
    <div className="form">
      <div className="appt-head">
        <div>
          <strong className="appt-time">{timeOf(a.starts_at)}</strong>
          <span className="muted small block">{dayLabel(dateOf(a.starts_at))} · {a.duration_minutes} min · {KIND_LABELS[a.kind]}</span>
        </div>
        <span className={`pill pill-${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
      </div>
      {a.patient_id ? (
        <Link to={`/patients/${a.patient_id}`} className="card list-row" onClick={onClose}>
          <span className="list-icon"><Icon name="person" /></span>
          <span className="list-main"><strong>{whoLabel(a)}</strong><span className="muted small">{[a.patients?.file_no, phone].filter(Boolean).join(' · ')}</span></span>
          <Icon name="chevron" className="muted" />
        </Link>
      ) : (
        <div className="card list-row static"><span className="list-main wrap"><strong>{whoLabel(a)}</strong><span className="muted small">{phone ?? 'No phone number'}</span></span></div>
      )}
      <dl className="details card">
        {a.reason ? <div><dt>Reason</dt><dd>{a.reason}</dd></div> : null}
        <div><dt>With</dt><dd>{clinicianName ?? 'Anyone'}</dd></div>
        <div><dt>Booked by</dt><dd>{SOURCE_LABEL[a.source]}</dd></div>
        {a.notes ? <div><dt>Note</dt><dd className="pre">{a.notes}</dd></div> : null}
      </dl>

      {a.status === 'booked' ? (
        <>
          {a.patient_id ? (
            <button type="button" className="btn btn-primary btn-block" disabled={!online || checkIn.isPending} onClick={() => void attempt(async () => { await checkIn.mutateAsync(a.id); onClose(); })}>
              <Icon name="person" /> Arrived: start the visit
            </button>
          ) : (
            <Link className="btn btn-primary btn-block" to={registerLink(a)} onClick={onClose}>Register as a patient</Link>
          )}
          <div className="detail-actions">
            {phone ? <a className="btn btn-secondary" href={whatsAppLink(phone, reminderText({ firstName, startsAt: a.starts_at, kind: a.kind, practiceName: settings.data?.practice_name ?? 'the practice' }))} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> Send reminder</a> : null}
            {phone ? <a className="btn btn-secondary" href={`tel:${phone.replace(/\s/g, '')}`}><Icon name="phone" /> Call</a> : null}
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>Change</button>
          </div>
          <div className="detail-actions">
            {!future ? <button type="button" className="btn btn-link" disabled={!online} onClick={() => setStatus('no_show')}>Didn't arrive (no-show)</button> : null}
            <button type="button" className="btn btn-link btn-danger-text" disabled={!online} onClick={() => { if (window.confirm('Cancel this booking? It stays in the diary as cancelled.')) setStatus('cancelled'); }}>Cancel booking</button>
            {future ? (
              <button type="button" className="btn btn-link btn-danger-text" disabled={!online || del.isPending} onClick={() => {
                if (window.confirm('Delete this booking completely? Only if it was made by mistake. To keep a record, cancel it instead.')) void attempt(async () => { await del.mutateAsync(a.id); onClose(); });
              }}>Delete (made by mistake)</button>
            ) : null}
          </div>
        </>
      ) : null}

      {a.status === 'arrived' ? (
        <div className="detail-actions">
          {canSeeClinical(me) && a.encounter_id && a.patient_id ? <Link className="btn btn-primary" to={`/patients/${a.patient_id}/notes/new?visit=${a.encounter_id}`} onClick={onClose}>Write note</Link> : null}
          {accounting && a.encounter_id && a.patient_id ? <Link className="btn btn-secondary" to={`/billing/new?patient=${a.patient_id}&visit=${a.encounter_id}`} onClick={onClose}>Bill</Link> : null}
          <button type="button" className="btn btn-secondary" disabled={!online} onClick={() => setStatus('seen')}>Mark as seen</button>
        </div>
      ) : null}
      {accounting && a.status === 'seen' && a.encounter_id && a.patient_id ? (
        <Link className="btn btn-secondary btn-block" to={`/billing/new?patient=${a.patient_id}&visit=${a.encounter_id}`} onClick={onClose}>Bill this visit</Link>
      ) : null}
      {a.status === 'cancelled' || a.status === 'no_show' ? (
        <button type="button" className="btn btn-secondary btn-block" disabled={!online} onClick={() => setStatus('booked')}>Put back as booked</button>
      ) : null}

      {checkIn.isError ? <p className="alert alert-error" role="alert">{friendlyError(checkIn.error)}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      {del.isError ? <p className="alert alert-error" role="alert">{friendlyError(del.error)}</p> : null}
    </div>
  );
}
