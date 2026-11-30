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
