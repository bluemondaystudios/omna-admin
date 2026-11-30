import { Fragment } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAppointments, useCheckIn, useSettings, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { todayISO } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { STATUS_LABEL, STATUS_TONE, dayLabel, localToIso, shiftDate, timeOf } from '../../lib/diary';
import { disciplineLabel } from '../../lib/disciplines';
import { buildRoute, gapText, isTight, mapsLink, onMyWayText, routeLink, wazeLink, type Stop } from '../../lib/route';
import { whatsAppLink } from '../../lib/whatsapp';
import { KIND_LABELS } from '../clinical/VisitsSection';
import { whoLabel } from '../diary/AppointmentSheet';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function StopCard({ stop, myName, practiceName }: { stop: Stop; myName: string; practiceName: string }) {
  const online = useOnline();
  const checkIn = useCheckIn();
  const a = stop.appointment;
  const phone = a.patients?.phone ?? a.caller_phone;
  const firstName = a.patients ? (a.patients.preferred_name || a.patients.first_name) : (a.caller_name ?? '').split(' ')[0] ?? '';
  const time = timeOf(a.starts_at);
  const done = a.status === 'arrived' || a.status === 'seen';
  return (
    <li className={`card stop${done ? ' stop-done' : ''}`}>
      <div className="stop-head">
        <span className="stop-number" aria-hidden="true">{stop.number}</span>
        <div className="stop-main">
          <strong>{time}–{timeOf(stop.end.toISOString())} · {a.patient_id ? <Link to={`/patients/${a.patient_id}`}>{whoLabel(a)}</Link> : whoLabel(a)}</strong>
          <span className="muted small">{[KIND_LABELS[a.kind], a.reason].filter(Boolean).join(' · ')}</span>
        </div>
        <span className={`pill pill-${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
      </div>
      {stop.address ? (
        <p className="stop-address">
          <Icon name="home" size={18} />
          <span><span className="pre">{stop.address}</span>{stop.addressFrom === 'booking' ? <span className="muted small stop-address-note">Address on the booking</span> : null}</span>
        </p>
      ) : a.kind === 'home_visit' ? (
        <p className="alert alert-warn small">No address yet. Add one to the {a.patient_id ? 'patient’s details or the ' : ''}booking.</p>
      ) : null}
      <div className="stop-actions">
        {stop.address ? (
          <>
            <a className="btn btn-secondary btn-sm" href={mapsLink(stop.address)} target="_blank" rel="noopener noreferrer"><Icon name="building" size={18} /> Maps</a>
            <a className="btn btn-secondary btn-sm" href={wazeLink(stop.address)} target="_blank" rel="noopener noreferrer">Waze</a>
          </>
        ) : null}
        {phone ? <a className="btn btn-secondary btn-sm" href={`tel:${phone.replace(/\s/g, '')}`}><Icon name="phone" size={18} /> Call</a> : null}
        {phone && !done ? (
          <a className="btn btn-secondary btn-sm" href={whatsAppLink(phone, onMyWayText({ firstName, myName, practiceName, time }))} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} /> On my way</a>
        ) : null}
        {a.status === 'booked' && a.patient_id ? (
          <button type="button" className="btn btn-primary btn-sm" disabled={!online || checkIn.isPending} onClick={() => void attempt(() => checkIn.mutateAsync(a.id))}>Arrived</button>
        ) : null}
      </div>
      {checkIn.isError ? <p className="alert alert-error small" role="alert">{friendlyError(checkIn.error)}</p> : null}
    </li>
  );
}

export function RoutePage() {
  const [params, setParams] = useSearchParams();
  const staff = useStaffList();
  const settings = useSettings();
  const me = staff.data?.find((s) => s.is_me);
  const clinicians = (staff.data ?? []).filter((s) => s.role === 'clinician' && s.active);
  const date = params.get('date') ?? todayISO();
  const who = params.get('who') ?? (me?.role === 'clinician' ? me.user_id : clinicians[0]?.user_id ?? '');
  const q = useAppointments(localToIso(date, '00:00'), localToIso(shiftDate(date, 1), '00:00'));
  const set = (patch: Record<string, string>) => setParams((p) => { const n = new URLSearchParams(p); Object.entries(patch).forEach(([k, v]) => n.set(k, v)); return n; }, { replace: true });

  const stops = buildRoute(q.data ?? [], who || null);
  const withAddress = stops.filter((s) => s.address && s.appointment.status === 'booked');
  const route = routeLink(withAddress.map((s) => s.address!));
  const person = clinicians.find((c) => c.user_id === who);
  const myName = me?.display_name ?? 'your therapist';
  const practiceName = settings.data?.practice_name ?? 'Omnacare';

  return (
    <div className="page">
      <PageHeader title="Visit route" back="/" sub={person ? [person.display_name, disciplineLabel(person.discipline)].filter(Boolean).join(' · ') : undefined} />

      <div className="route-bar">
        <div className="route-date">
          <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => set({ date: shiftDate(date, -1) })}><Icon name="chevron" style={{ transform: 'rotate(180deg)' }} /></button>
          <strong>{dayLabel(date)}</strong>
          <button type="button" className="icon-btn" aria-label="Next day" onClick={() => set({ date: shiftDate(date, 1) })}><Icon name="chevron" /></button>
        </div>
        {date !== todayISO() ? <button type="button" className="btn btn-link" onClick={() => set({ date: todayISO() })}>Today</button> : null}
        <select className="input" aria-label="Whose route" value={who} onChange={(e) => set({ who: e.target.value })}>
          {clinicians.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name}{c.is_me ? ' (me)' : ''}</option>)}
        </select>
      </div>

      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && stops.length === 0 ? (
        <EmptyState icon="calendar" title="No visits booked">Nothing booked for {person?.display_name ?? 'this clinician'} on {dayLabel(date)}. Book visits in the <Link to="/diary">Diary</Link>, with this clinician under “With”.</EmptyState>
      ) : null}

      {stops.length > 0 ? (
        <>
          <div className="card route-summary">
            <span>
              <strong>{stops.length} visit{stops.length === 1 ? '' : 's'}</strong>
              <span className="muted small"> · {timeOf(stops[0]!.appointment.starts_at)}–{timeOf(stops[stops.length - 1]!.end.toISOString())}</span>
            </span>
            {route ? (
              <a className="btn btn-primary" href={route} target="_blank" rel="noopener noreferrer"><Icon name="building" size={20} /> Open route in Google Maps</a>
            ) : null}
            {route ? <span className="muted small">From where you are now, through the {withAddress.length} visit{withAddress.length === 1 ? '' : 's'} still to do, in order{withAddress.length > 10 ? ' (Google Maps takes the first 10)' : ''}.</span> : null}
          </div>
          <ol className="route-list">
            {stops.map((s, i) => (
              <Fragment key={s.appointment.id}>
                <StopCard stop={s} myName={myName} practiceName={practiceName} />
                {s.gapToNext !== null ? (
                  <li className={`route-gap${isTight(s, stops[i + 1]) ? ' route-gap-tight' : ''}`} aria-label={gapText(s.gapToNext)}>
                    {isTight(s, stops[i + 1]) ? <Icon name="alert" size={16} /> : null} {gapText(s.gapToNext)}{isTight(s, stops[i + 1]) ? ': little or no time to travel' : ''}
                  </li>
                ) : null}
              </Fragment>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}
