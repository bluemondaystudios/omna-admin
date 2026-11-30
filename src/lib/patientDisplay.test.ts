import { describe, expect, it } from 'vitest';
import { ageSex, patientName } from './patientDisplay';

describe('patient display', () => {
  it('shows a preferred name only when it differs', () => {
    expect(patientName({ first_name: 'Thandiwe', last_name: 'Mokoena', preferred_name: 'Thandi' })).toBe('Thandiwe (Thandi) Mokoena');
    expect(patientName({ first_name: 'Sipho', last_name: 'Dlamini', preferred_name: 'sipho' })).toBe('Sipho Dlamini');
    expect(patientName({ first_name: 'Sipho', last_name: 'Dlamini', preferred_name: null })).toBe('Sipho Dlamini');
  });
  it('shows age in years, or months for babies', () => {
    expect(ageSex({ date_of_birth: '1980-01-01', sex: 'male' }, '2026-11-30')).toBe('46 yrs · Male');
    expect(ageSex({ date_of_birth: '2026-03-15', sex: 'female' }, '2026-11-30')).toBe('8 months · Female');
    expect(ageSex({ date_of_birth: '2026-11-01', sex: null }, '2026-11-30')).toBe('0 months');
    expect(ageSex({ date_of_birth: null, sex: null }, '2026-11-30')).toBe('');
  });
});
