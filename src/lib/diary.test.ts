import { describe, expect, it } from 'vitest';
import { clashes, dateOf, dayLabel, daySlots, localToIso, reminderText, shiftDate, timeOf, weekOf } from './diary';

describe('diary', () => {
  it('makes slots between opening and closing', () => {
    expect(daySlots('08:00', '09:00', 15)).toEqual(['08:00', '08:15', '08:30', '08:45']);
    expect(daySlots('08:00:00', '17:00:00', 30)).toHaveLength(18);
    expect(daySlots('08:00', '08:20', 15)).toEqual(['08:00']);
  });
  it('turns local date and time into a timestamp and back', () => {
    const iso = localToIso('2026-12-02', '09:15');
    expect(timeOf(iso)).toBe('09:15');
    expect(dateOf(iso)).toBe('2026-12-02');
  });
  it('knows the week (Monday first) and moves by days', () => {
    expect(weekOf('2026-12-02')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weekOf('2026-11-30')[0]).toBe('2026-11-30');
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayLabel('2026-12-02')).toBe('Wed 2 Dec 2026');
  });
  it('warns about overlapping bookings for the same clinician only', () => {
    const a = { id: 'a', starts_at: localToIso('2026-12-02', '09:00'), duration_minutes: 15, clinician_id: 'dr', status: 'booked' as const };
    const b = { starts_at: localToIso('2026-12-02', '09:10'), duration_minutes: 15, clinician_id: 'dr', status: 'booked' as const };
    expect(clashes(b, [a])).toHaveLength(1);
    expect(clashes({ ...b, starts_at: localToIso('2026-12-02', '09:15') }, [a])).toHaveLength(0);
    expect(clashes({ ...b, clinician_id: 'nurse' }, [a])).toHaveLength(0);
    expect(clashes(b, [{ ...a, status: 'cancelled' }])).toHaveLength(0);
    expect(clashes({ ...a }, [a])).toHaveLength(0); // itself
  });
  it('writes a reminder', () => {
    const t = reminderText({ firstName: 'Thandi', startsAt: localToIso('2026-12-02', '09:15'), kind: 'in_person', practiceName: 'Omnacare Multidisciplinary Practice' });
    expect(t).toBe('Hi Thandi, this is a reminder of your appointment at Omnacare Multidisciplinary Practice on Wed 2 Dec 2026 at 09:15. Please reply if you need to change it.');
    expect(reminderText({ firstName: 'S', startsAt: localToIso('2026-12-02', '09:15'), kind: 'virtual', practiceName: 'V' })).toContain('video consultation with V');
    expect(reminderText({ firstName: 'S', startsAt: localToIso('2026-12-02', '09:15'), kind: 'home_visit', practiceName: 'V' })).toContain('your home visit from V on');
  });
});
