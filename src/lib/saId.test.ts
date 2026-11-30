import { describe, expect, it } from 'vitest';
import { ageOn, parseSaId } from './saId';

const today = new Date('2026-11-30T10:00:00Z');

describe('parseSaId', () => {
  it('reads date of birth, sex and citizenship from a valid number', () => {
    expect(parseSaId('8001015009087', today)).toEqual({ dateOfBirth: '1980-01-01', sex: 'male', citizen: true });
    expect(parseSaId('800101 0009 08 2', today)?.sex).toBe('female');
  });
  it('puts recent years in the 2000s', () => {
    expect(parseSaId('1503125800088', today)?.dateOfBirth).toBe('2015-03-12');
  });
  it('rejects a wrong check digit, a bad date or the wrong length', () => {
    expect(parseSaId('8001015009088', today)).toBeNull();
    expect(parseSaId('8002305009084', today)).toBeNull(); // 30 Feb
    expect(parseSaId('800101500908', today)).toBeNull();
    expect(parseSaId('', today)).toBeNull();
  });
});

describe('ageOn', () => {
  it('counts whole years, birthday included', () => {
    expect(ageOn('1980-01-01', '2026-11-30')).toBe(46);
    expect(ageOn('2000-12-01', '2026-11-30')).toBe(25);
    expect(ageOn('2000-11-30', '2026-11-30')).toBe(26);
  });
});
