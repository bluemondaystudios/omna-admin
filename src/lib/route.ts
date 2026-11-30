// A clinician's day of visits as a route: stops in time order, where each one is, the time between them, and map links.
import type { Appointment } from './types';

export interface Stop {
  appointment: Appointment;
  /** 1, 2, 3… in time order */
  number: number;
  address: string | null;
  /** Where the address came from: the booking itself, or the patient's file */
  addressFrom: 'booking' | 'patient' | null;
  start: Date;
  end: Date;
  /** Minutes from the end of this visit to the start of the next one (null for the last) */
  gapToNext: number | null;
}

/** Less time than this between two home visits is flagged: there's travelling to do. */
export const TIGHT_GAP_MINUTES = 15;

type WithAddress = Appointment & { patients?: (Appointment['patients'] & { address?: string | null }) | null };

/** The day's visits for one clinician, excluding cancelled ones and no-shows, earliest first. */
export function buildRoute(appointments: WithAddress[], clinicianId: string | null): Stop[] {
  const rows = appointments
    .filter((a) => (clinicianId ? a.clinician_id === clinicianId : true) && a.status !== 'cancelled' && a.status !== 'no_show')
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const stops = rows.map((a, i): Stop => {
    const own = a.visit_address?.trim() || null;
    const home = a.patients?.address?.trim() || null;
    const start = new Date(a.starts_at);
    return {
      appointment: a, number: i + 1, address: own ?? home, addressFrom: own ? 'booking' : home ? 'patient' : null,
      start, end: new Date(start.getTime() + a.duration_minutes * 60_000), gapToNext: null,
    };
  });
  stops.forEach((s, i) => {
    const next = stops[i + 1];
    if (next) s.gapToNext = Math.round((next.start.getTime() - s.end.getTime()) / 60_000);
  });
  return stops;
}

/** A gap that's too short to drive to the next home visit (or an overlap) */
export function isTight(s: Stop, next: Stop | undefined): boolean {
  if (s.gapToNext === null || !next) return false;
  const travelling = s.appointment.kind === 'home_visit' || next.appointment.kind === 'home_visit';
  return s.gapToNext < 0 || (travelling && s.gapToNext < TIGHT_GAP_MINUTES);
}

export function gapText(minutes: number): string {
  if (minutes < 0) return `Overlaps the next visit by ${-minutes} min`;
  if (minutes === 0) return 'No time before the next visit';
  if (minutes < 60) return `${minutes} min before the next visit`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h${m ? ` ${m} min` : ''} before the next visit`;
}

const oneLine = (address: string) => address.replace(/\s*\n\s*/g, ', ').trim();

export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(oneLine(address))}`;
export const wazeLink = (address: string) => `https://waze.com/ul?q=${encodeURIComponent(oneLine(address))}&navigate=yes`;

/** Google Maps directions from where the phone is now through every stop, in order. Google allows 9 stops between. */
export function routeLink(addresses: string[]): string | null {
  const list = addresses.map(oneLine).filter(Boolean).slice(0, 10);
  if (list.length === 0) return null;
  const destination = list[list.length - 1]!;
  const waypoints = list.slice(0, -1);
  const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving' });
  if (waypoints.length) params.set('waypoints', waypoints.join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** WhatsApp text when leaving for a visit. */
export function onMyWayText(o: { firstName: string; myName: string; practiceName: string; time: string }): string {
  return `Hi ${o.firstName}, this is ${o.myName} from ${o.practiceName}. I'm on my way for your ${o.time} home visit. See you soon.`;
}
