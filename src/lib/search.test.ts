import { describe, expect, it } from 'vitest';
import { searchTerms } from './search';

describe('searchTerms', () => {
  it('splits names into words', () => {
    expect(searchTerms('  Thandi  Mokoena ')).toEqual(['thandi', 'mokoena']);
  });
  it('joins phone digits and turns +27 into 0', () => {
    expect(searchTerms('082 000 0001')).toEqual(['0820000001']);
    expect(searchTerms('+27 82 000-0001')).toEqual(['0820000001']);
  });
  it('keeps file and ID numbers', () => {
    expect(searchTerms('OC-00012')).toEqual(['oc-00012']);
    expect(searchTerms('800101 5009 087')).toEqual(['8001015009087']);
  });
  it('drops characters that would break the filter', () => {
    expect(searchTerms('a%b,c*(d)')).toEqual(['abcd']);
    expect(searchTerms('')).toEqual([]);
  });
});
