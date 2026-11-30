import { describe, expect, it } from 'vitest';
import { buildProgrammePdf } from './programmePdf';

const base = {
  patient: { first_name: 'Thabo', last_name: 'Molefe' },
  practice: { practice_name: 'Omnacare Multidisciplinary Practice', phone: '076 034 4131', email: 'k@example.com', address: 'Boksburg' },
  dateIso: '2026-11-30',
  compress: false,
};
const item = (name: string, extra = {}) => ({ id: name, position: 0, exercise_id: null, name, instructions: 'Lie on your back and lift.', image_path: null, sets: 3, reps: 12, hold_seconds: null, frequency: 'Once a day', notes: null, ...extra });

describe('buildProgrammePdf', () => {
  it('prints the patient, the exercises with their dose, and the safety line', () => {
    const t = buildProgrammePdf({ ...base, programme: { title: 'Knee: week 6', notes: 'Ice after if sore', items: [item('Glute bridge'), item('Heel slides', { notes: 'Go gently' })] } }).output();
    expect(t).toContain('Knee: week 6');
    expect(t).toContain('For Thabo Molefe');
    expect(t).toContain('30 Nov 2026');
    expect(t).toContain('1. Glute bridge');
    expect(t).toContain('3 sets × 12 reps');
    expect(t).toContain('Note: Go gently');
    expect(t).toContain('Ice after if sore');
    expect(t).toContain('Stop and contact us');
  });
  it('runs onto more pages for a long programme, numbering them', () => {
    const items = Array.from({ length: 14 }, (_, i) => item(`Exercise ${i + 1}`));
    const doc = buildProgrammePdf({ ...base, programme: { title: 'Long', notes: null, items } });
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(doc.output()).toContain(`Page 2 of ${doc.getNumberOfPages()}`);
  });
});
