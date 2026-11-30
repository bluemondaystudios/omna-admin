import { describe, expect, it } from 'vitest';
import { canSeeClinical, roleLabel } from './roles';

describe('roles', () => {
  it('labels roles plainly', () => {
    expect(roleLabel({ role: 'clinician', is_admin: true })).toBe('Clinician · Admin');
    expect(roleLabel({ role: 'reception', is_admin: false })).toBe('Reception');
  });
  it('only clinicians see clinical information', () => {
    expect(canSeeClinical({ role: 'clinician' })).toBe(true);
    expect(canSeeClinical({ role: 'reception' })).toBe(false);
    expect(canSeeClinical(null)).toBe(false);
  });
});
