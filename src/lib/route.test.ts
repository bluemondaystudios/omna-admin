import { describe, expect, it } from 'vitest';
import { buildRoute, gapText, isTight, onMyWayText, routeLink, wazeLink } from './route';
import type { Appointment } from './types';

const a = (p: Partial<Appointment> & { address?: string | null }): Appointment => ({
  id: Math.random().toString(), patient_id: 'p', caller_name: null, caller_phone: null, starts_at: '2026-12-01T07:00:00Z', duration_minutes: 60,
  kind: 'home_visit', reason: null, clinician_id: 'c1', status: 'booked', source: 'phone', encounter_id: null, notes: null, created_at: '',
  visit_address: null, patients: { first_name: 'Ruth', last_name: 'Ndlovu', preferred_name: null, file_no: 'OC-00001', phone: '072 000 0004', address: p.address === undefined ? '12 Oak St\nBoksburg' : p.address } as never, ...p,
});

describe('buildRoute', () => {
  const day = [
    a({ starts_at: '2026-12-01T09:00:00Z', duration_minutes: 45 }),
    a({ starts_at: '2026-12-01T07:00:00Z', visit_address: 'Sunrise Care Home, Benoni' }),
    a({ starts_at: '2026-12-01T08:05:00Z', address: null }),
    a({ starts_at: '2026-12-01T08:30:00Z', clinician_id: 'c2' }),
    a({ starts_at: '2026-12-01T10:00:00Z', status: 'cancelled' }),
  ];
  const r = buildRoute(day, 'c1');
  it("keeps one clinician's visits in time order, leaving out cancelled ones", () => {
    expect(r.map((s) => s.appointment.starts_at.slice(11, 16))).toEqual(['07:00', '08:05', '09:00']);
    expect(r.map((s) => s.number)).toEqual([1, 2, 3]);
  });
  it('uses the booking address first, then the patient\'s', () => {
    expect(r[0]!.address).toBe('Sunrise Care Home, Benoni');
    expect(r[0]!.addressFrom).toBe('booking');
    expect(r[1]!.address).toBeNull();
    expect(r[2]!.addressFrom).toBe('patient');
  });
  it('works out the time between visits and flags a tight one', () => {
    expect(r.map((s) => s.gapToNext)).toEqual([5, -5, null]);
    expect(isTight(r[0]!, r[1])).toBe(true);
    expect(gapText(5)).toBe('5 min before the next visit');
    expect(gapText(-5)).toBe('Overlaps the next visit by 5 min');
    expect(gapText(90)).toBe('1 h 30 min before the next visit');
  });
});

describe('links and messages', () => {
  it('builds a Google Maps route through the stops, from where the phone is', () => {
    const url = routeLink(['A Street, Boksburg', '', 'B Road\nBenoni', 'C Ave, Germiston'])!;
    const u = new URL(url);
    expect(u.searchParams.get('destination')).toBe('C Ave, Germiston');
    expect(u.searchParams.get('waypoints')).toBe('A Street, Boksburg|B Road, Benoni');
    expect(u.searchParams.has('origin')).toBe(false);
    expect(routeLink([])).toBeNull();
  });
  it('makes a Waze link and an on-my-way message', () => {
    expect(wazeLink('12 Oak St\nBoksburg')).toBe('https://waze.com/ul?q=12%20Oak%20St%2C%20Boksburg&navigate=yes');
    expect(onMyWayText({ firstName: 'Ruth', myName: 'Faatimah Essop', practiceName: 'Omnacare', time: '09:00' }))
      .toBe("Hi Ruth, this is Faatimah Essop from Omnacare. I'm on my way for your 09:00 home visit. See you soon.");
  });
});
