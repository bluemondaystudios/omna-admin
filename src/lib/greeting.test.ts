import { describe, expect, it } from 'vitest';
import { greeting, greetingName } from './greeting';
import { safeSvgDataUrl } from '../features/auth/MfaSteps';

describe('greeting', () => {
  it('fits the time of day', () => {
    expect(greeting(8)).toBe('Good morning');
    expect(greeting(13)).toBe('Good afternoon');
    expect(greeting(19)).toBe('Good evening');
  });
  it('keeps a title with the surname', () => {
    expect(greetingName('Dr A.H. Smith')).toBe('Dr Smith');
    expect(greetingName('Faatimah Essop')).toBe('Faatimah');
    expect(greetingName('Sr Nomsa Dube')).toBe('Sr Dube');
    expect(greetingName('Thandi Mokoena')).toBe('Thandi');
    expect(greetingName('Dr')).toBe('Dr');
    expect(greetingName('  ')).toBe('');
  });
});

describe('QR code', () => {
  it('encodes the raw SVG so # and spaces survive', () => {
    const url = safeSvgDataUrl('data:image/svg+xml;utf-8,<svg fill="#000"></svg>');
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,%3Csvg')).toBe(true);
    expect(url).not.toContain('#');
  });
});
