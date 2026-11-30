// Diary helpers: slots, weeks, clashes and reminder messages. Times are the device's local time (South Africa).
import { formatDate } from './dates';
import type { EncounterKind } from './types';

export type AppointmentStatus = 'booked' | 'arrived' | 'seen' | 'no_show' | 'cancelled';
export type BookingSource = 'phone' | 'whatsapp' | 'email' | 'walk_in' | 'website' | 'other';

export const STATUS_LABEL: Record<AppointmentStatus, string> = { booked: 'Booked', arrived: 'Arrived', seen: 'Seen', no_show: 'No-show', cancelled: 'Cancelled' };
export const STATUS_TONE: Record<AppointmentStatus, 'grey' | 'amber' | 'red' | 'green'> = { booked: 'grey', arrived: 'amber', seen: 'green', no_show: 'red', cancelled: 'grey' };
export const SOURCE_LABEL: Record<BookingSource, string> = { phone: 'Phone', whatsapp: 'WhatsApp', email: 'Email', walk_in: 'Walk-in', website: 'Website', other: 'Other' };
export const DURATIONS = [15, 30, 45, 60, 90] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** A local date and "HH:MM" as an ISO timestamp (UTC), for the database. */
export function localToIso(dateIso: string, time: string): string {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

/** "09:15" in local time. */
export function timeOf(timestamp: string): string {
  const d = new Date(timestamp);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The local date (yyyy-mm-dd) of a timestamp. */
export function dateOf(timestamp: string): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Slot start times from `start` up to (not including) `end`, e.g. 08:00, 08:15 … 16:45. Accepts "HH:MM" or "HH:MM:SS". */
export function daySlots(start: string, end: string, minutes: number): string[] {
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number) as [number, number]; return h * 60 + m; };
  const out: string[] = [];
  for (let t = toMin(start); t + minutes <= toMin(end); t += minutes) out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  return out;
}

/** Monday to Sunday of the week containing `dateIso`. */
export function weekOf(dateIso: string): string[] {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setUTCDate(monday.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
}

export function shiftDate(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  const x = new Date(Date.UTC(y, m - 1, d + days));
  return x.toISOString().slice(0, 10);
}

/** "Tue 2 Dec 2026" */
export function dayLabel(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-ZA', { weekday: 'short', timeZone: 'UTC' });
  return `${wd} ${formatDate(dateIso)}`;
}

interface Slotted {
  id?: string;
  starts_at: string;
  duration_minutes: number;
  clinician_id: string | null;
  status: AppointmentStatus;
}

/** Does this booking overlap another active one for the same clinician? (Double-booking is allowed, but warned about.) */
export function clashes(candidate: Slotted, others: Slotted[]): Slotted[] {
  if (!candidate.clinician_id) return [];
  const s = new Date(candidate.starts_at).getTime();
  const e = s + candidate.duration_minutes * 60_000;
  return others.filter((o) => {
    if (o.id && o.id === candidate.id) return false;
    if (o.clinician_id !== candidate.clinician_id || o.status === 'cancelled' || o.status === 'no_show') return false;
    const os = new Date(o.starts_at).getTime();
    return os < e && os + o.duration_minutes * 60_000 > s;
  });
}

/** WhatsApp reminder text. */
export function reminderText(o: { firstName: string; startsAt: string; kind: EncounterKind; practiceName: string }): string {
  const what = o.kind === 'virtual' ? 'video consultation' : o.kind === 'telephonic' ? 'phone consultation' : o.kind === 'home_visit' ? 'home visit' : 'appointment';
  const where = o.kind === 'in_person' ? ` at ${o.practiceName}` : o.kind === 'home_visit' ? ` from ${o.practiceName}` : ` with ${o.practiceName}`;
  return `Hi ${o.firstName}, this is a reminder of your ${what}${where} on ${dayLabel(dateOf(o.startsAt))} at ${timeOf(o.startsAt)}. Please reply if you need to change it.`;
}
