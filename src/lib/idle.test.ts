import { describe, expect, it } from 'vitest';
import { idleMinutes, msUntilIdleSignOut } from './idle';

describe('idle sign-out', () => {
  it('counts down from the last activity', () => {
    expect(msUntilIdleSignOut(0, 60_000, 15)).toBe(14 * 60_000);
    expect(msUntilIdleSignOut(0, 15 * 60_000, 15)).toBe(0);
    expect(msUntilIdleSignOut(0, 20 * 60_000, 15)).toBe(0);
  });
  it('keeps the setting in range', () => {
    expect(idleMinutes(undefined)).toBe(15);
    expect(idleMinutes(null)).toBe(15);
    expect(idleMinutes(1)).toBe(5);
    expect(idleMinutes(1000)).toBe(240);
    expect(idleMinutes(30)).toBe(30);
  });
});
