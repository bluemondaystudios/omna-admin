import { describe, expect, it } from 'vitest';
import { COMMON_CODES, codeLabel, normaliseCode, searchCodes } from './icd10';

describe('ICD-10', () => {
  it('tidies typed codes', () => {
    expect(normaliseCode('e119')).toBe('E11.9');
    expect(normaliseCode('E11.9')).toBe('E11.9');
    expect(normaliseCode(' i10 ')).toBe('I10');
    expect(normaliseCode('s93.40')).toBe('S93.40');
    expect(normaliseCode('hypertension')).toBeNull();
    expect(normaliseCode('1I0')).toBeNull();
  });
  it('every code in the starter list is well formed and unique', () => {
    for (const c of COMMON_CODES) expect(normaliseCode(c.code)).toBe(c.code);
    expect(new Set(COMMON_CODES.map((c) => c.code)).size).toBe(COMMON_CODES.length);
  });
  it('finds codes by code or by words', () => {
    expect(searchCodes('M54.5')[0]?.code).toBe('M54.5');
    expect(searchCodes('m545')[0]?.code).toBe('M54.5');
    expect(searchCodes('back pain').map((c) => c.code)).toContain('M54.5');
    expect(searchCodes('knee').map((c) => c.code)).toEqual(expect.arrayContaining(['M17.9', 'S83.5']));
    expect(searchCodes('')).toEqual([]);
    expect(codeLabel('G35')).toBe('Multiple sclerosis');
  });
});
