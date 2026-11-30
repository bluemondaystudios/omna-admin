import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAppointment, useAppointments, useSettings, useStaffList } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { STATUS_LABEL, STATUS_TONE, dateOf, dayLabel, daySlots, localToIso, shiftDate, timeOf, weekOf } from '../../lib/diary';
import { todayISO } from '../../lib/dates';
import type { Appointment } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Icon } from '../../ui/Icon';
import { BookingForm, type BookingDefaults } from './BookingForm';
import { AppointmentDetail, whoLabel } from './AppointmentSheet';

function AppointmentCard({ a, onOpen }: { a: Appointment; onOpen: () => void }) {
  return (
    <button type="button" className={`appt appt-${a.status}`} onClick={onOpen}>
      <span className="appt-main">
        <strong>{timeOf(a.starts_at)} · {whoLabel(a)}</strong>
        <span className="muted small">{[`${a.duration_minutes} min`, a.kind === 'virtual' ? 'Video' : a.kind === 'telephonic' ? 'Phone' : a.kind === 'home_visit' ? 'Home visit' : null, a.reason].filter(Boolean).join(' · ')}</span>
      </span>
      <span className={`pill pill-${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
    </button>
  );
}

export function DiaryPage() {
  const [params, setParams] = useSearchParams();
  const today = todayISO();
  const date = params.get('date') ?? today;
  const view = params.get('view') === 'week' ? 'week' : 'day';
  const settings = useSettings();
  const staff = useStaffList();
  const clinicians = (staff.data ?? []).filter((s) => s.role === 'clinician' && s.active);
  const [clinician, setClinician] = useState('');
  const [booking, setBooking] = useState<BookingDefaults | null>(params.get('book') ? { date, patientId: params.get('patient') ?? undefined } : null);
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const opened = useAppointment(openId ?? undefined);

  const days = view === 'week' ? weekOf(date) : [date];
  const range = useAppointments(localToIso(days[0]!, '00:00'), localToIso(shiftDate(days[days.length - 1]!, 1), '00:00'));
  const shown = (range.data ?? []).filter((a) => !clinician || a.clinician_id === clinician || a.clinician_id === null);
  const go = (patch: Record<string, string>) => setParams({ date, ...(view === 'week' ? { view } : {}), ...patch }, { replace: true });

  const slotMin = settings.data?.slot_minutes ?? 60;
  const slots = useMemo(() => daySlots(settings.data?.diary_start ?? '09:00', settings.data?.diary_end ?? '18:00', slotMin), [settings.data, slotMin]);

  // Day view rows: every slot, with the bookings that start in it; bookings outside the hours get rows of their own
  const dayRows = useMemo(() => {
    if (view !== 'day') return [];
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const byTime = new Map<string, Appointment[]>();
    for (const a of shown) {
      const m = toMin(timeOf(a.starts_at));
      const slot = slots.find((s) => m >= toMin(s) && m < toMin(s) + slotMin) ?? timeOf(a.starts_at);
      byTime.set(slot, [...(byTime.get(slot) ?? []), a]);
    }
    const times = [...new Set([...slots, ...byTime.keys()])].sort();
    return times.map((t) => ({ time: t, items: byTime.get(t) ?? [] }));
  }, [shown, slots, slotMin, view]);

  const active = shown.filter((a) => a.status !== 'cancelled');

  return (
    <div className="page">
      <PageHeader title="Diary" sub={`${active.length} booking${active.length === 1 ? '' : 's'}${view === 'week' ? ' this week' : ''}`}>
        <Link className="btn btn-secondary btn-sm" to={`/route?date=${date}`}><Icon name="home" size={20} /> Route</Link>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setBooking({ date })}><Icon name="plus" size={20} /> Book</button>
      </PageHeader>

      <div className="diary-bar">
        <button type="button" className="icon-btn" aria-label={view === 'week' ? 'Previous week' : 'Previous day'} onClick={() => go({ date: shiftDate(date, view === 'week' ? -7 : -1) })}><Icon name="chevron" style={{ transform: 'rotate(180deg)' }} /></button>
        <label className="diary-date">
          <strong>{view === 'week' ? `Week of ${dayLabel(days[0]!)}` : dayLabel(date)}</strong>
          <input type="date" aria-label="Go to date" value={date} onChange={(e) => e.target.value && go({ date: e.target.value })} />
        </label>
        <button type="button" className="icon-btn" aria-label={view === 'week' ? 'Next week' : 'Next day'} onClick={() => go({ date: shiftDate(date, view === 'week' ? 7 : 1) })}><Icon name="chevron" /></button>
      </div>
      <div className="chips" role="tablist" aria-label="Diary view">
        <button type="button" role="tab" aria-selected={view === 'day'} className={`chip${view === 'day' ? ' is-active' : ''}`} onClick={() => setParams({ date }, { replace: true })}>Day</button>
        <button type="button" role="tab" aria-selected={view === 'week'} className={`chip${view === 'week' ? ' is-active' : ''}`} onClick={() => setParams({ date, view: 'week' }, { replace: true })}>Week</button>
        {date !== today ? <button type="button" className="chip" onClick={() => setParams(view === 'week' ? { view } : {}, { replace: true })}>Today</button> : null}
        {clinicians.length > 1 ? (
          <select className="input chip-select" aria-label="Show bookings for" value={clinician} onChange={(e) => setClinician(e.target.value)}>
            <option value="">Everyone</option>
            {clinicians.map((c) => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
          </select>
        ) : null}
      </div>

      {range.isError ? <p className="alert alert-error">Couldn't load the diary. {friendlyError(range.error)}</p> : null}

      {view === 'day' ? (
        <ol className="diary card" aria-busy={range.isPending}>
          {dayRows.map((r) => (
            <li key={r.time} className="diary-row">
              <span className="diary-time">{r.time}</span>
              <div className="diary-cell">
                {r.items.map((a) => <AppointmentCard key={a.id} a={a} onOpen={() => setOpenId(a.id)} />)}
                {r.items.every((a) => a.status === 'cancelled') ? (
                  <button type="button" className="slot-free" aria-label={`Book ${r.time}`} onClick={() => setBooking({ date, time: r.time })}>+</button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="week">
          {days.map((d) => {
            const items = shown.filter((a) => dateOf(a.starts_at) === d);
            const n = items.filter((a) => a.status !== 'cancelled').length;
            return (
              <section key={d} className={`section week-day${d === today ? ' is-today' : ''}`}>
                <button type="button" className="section-head week-head" onClick={() => setParams({ date: d }, { replace: true })}>
                  <h2>{dayLabel(d).replace(/ \d{4}$/, '')}</h2>
                  <span className="muted small">{n === 0 ? 'No bookings' : n === 1 ? '1 booking' : `${n} bookings`}</span>
                </button>
                {items.length > 0 ? <div className="card week-list">{items.map((a) => <AppointmentCard key={a.id} a={a} onOpen={() => setOpenId(a.id)} />)}</div> : null}
              </section>
            );
          })}
        </div>
      )}

      <Sheet open={booking !== null} onClose={() => setBooking(null)} title="Book appointment">
        {booking ? <BookingForm key={`${booking.date}-${booking.time}-${booking.patientId}`} defaults={booking} onDone={() => setBooking(null)} /> : null}
      </Sheet>
      <Sheet open={openId !== null} onClose={() => setOpenId(null)} title="Appointment">
        {openId && opened.data ? <AppointmentDetail key={opened.data.id + opened.data.status} appointment={opened.data} onClose={() => setOpenId(null)} /> : null}
        {opened.isError ? <p className="alert alert-error">{friendlyError(opened.error)}</p> : null}
      </Sheet>
    </div>
  );
}
