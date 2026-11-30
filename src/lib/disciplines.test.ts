import { describe, expect, it } from 'vitest';
import { disciplineLabel, serviceName, signatureTitle } from './disciplines';

describe('disciplines', () => {
  it('labels, titles and service names', () => {
    expect(disciplineLabel('occupational_therapy')).toBe('Occupational therapy');
    expect(disciplineLabel(null)).toBeNull();
    expect(signatureTitle(null, 'speech_audiology')).toBe('Speech Therapist & Audiologist');
    expect(signatureTitle('Medical Doctor & Physiotherapist', 'physiotherapy')).toBe('Medical Doctor & Physiotherapist');
    expect(signatureTitle('  ', null)).toBe('Clinician');
    expect(serviceName('physiotherapy')).toBe('physiotherapy');
    expect(serviceName(undefined)).toBe('our care');
  });
});

import { disciplinesOverlap } from './disciplines';
describe('disciplinesOverlap', () => {
  it('matches the combined speech and audiology discipline with either', () => {
    expect(disciplinesOverlap('speech_therapy', 'speech_audiology')).toBe(true);
    expect(disciplinesOverlap('speech_therapy', 'audiology')).toBe(false);
    expect(disciplinesOverlap('physiotherapy', 'physiotherapy')).toBe(true);
    expect(disciplinesOverlap(null, 'physiotherapy')).toBe(false);
  });
});
