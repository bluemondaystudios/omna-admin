import { describe, expect, it } from 'vitest';
import { friendlyError } from './supabase';

describe('friendlyError', () => {
  it('translates common failures', () => {
    expect(friendlyError(new Error('Invalid login credentials'))).toMatch(/don't match/);
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/Couldn't reach/);
    expect(friendlyError({ message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' })).toMatch(/wasn't found/);
    expect(friendlyError({ message: 'new row violates row-level security policy for table "patients"' })).toMatch(/isn't allowed/);
    expect(friendlyError({ message: 'Invalid TOTP code entered', code: 'mfa_verification_failed' })).toMatch(/code didn't work/);
  });
  it('passes database rule messages through', () => {
    expect(friendlyError({ message: 'A signed note cannot be changed or deleted. Add an addendum instead.' })).toBe(
      'A signed note cannot be changed or deleted. Add an addendum instead.',
    );
  });
});
