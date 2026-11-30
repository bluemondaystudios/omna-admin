import { describe, expect, it } from 'vitest';
import { doseText, matchesExercise, programmeFileName, STARTER_EXERCISES } from './exercises';

describe('doseText', () => {
  it('writes only the parts that are set', () => {
    expect(doseText({ sets: 3, reps: 12, hold_seconds: 5, frequency: 'Twice a day' })).toBe('3 sets × 12 reps · hold 5 s · Twice a day');
    expect(doseText({ sets: 1, reps: null, hold_seconds: 30, frequency: null })).toBe('1 set · hold 30 s');
    expect(doseText({ sets: null, reps: null, hold_seconds: null, frequency: null })).toBe('');
  });
});

describe('library helpers', () => {
  it('searches name, area and instructions', () => {
    const e = { name: 'Glute bridge', body_area: 'hip' as const, instructions: 'Lift your hips' };
    expect(matchesExercise(e, 'bridge')).toBe(true);
    expect(matchesExercise(e, 'HIP lift')).toBe(true);
    expect(matchesExercise(e, 'knee')).toBe(false);
  });
  it('makes a safe file name', () => {
    expect(programmeFileName('Thabo', 'Molefe', '2026-11-30')).toBe('Exercises-Thabo-Molefe-2026-11-30.pdf');
    expect(programmeFileName("Zoë", "O'Neil-Smith", '2026-11-30')).toBe('Exercises-Zoe-O-Neil-Smith-2026-11-30.pdf');
  });
  it('has a starter list that fits the database rules', () => {
    const names = STARTER_EXERCISES.map((s) => s.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const s of STARTER_EXERCISES) {
      expect(s.name.length).toBeLessThanOrEqual(120);
      expect(s.instructions.length).toBeLessThanOrEqual(2000);
      if (s.default_sets) expect(s.default_sets).toBeLessThanOrEqual(20);
      if (s.default_hold_seconds) expect(s.default_hold_seconds).toBeLessThanOrEqual(600);
    }
  });
});
