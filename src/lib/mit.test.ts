import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { batches, mitFromTable, parseCsv, parseXlsx } from './mit';

// A small made-up extract shaped like the Department of Health's MIT layout
const CSV = '﻿Chapter_No,Group_Code,ICD10_3_Code,ICD10_3_Code_Desc,ICD10_Code,WHO_Full_Desc,Valid_ICD10_ClinicalUse,Valid_ICD10_Primary,Gender\r\n' +
  '9,I10-I15,I10,Essential (primary) hypertension,I10,Essential (primary) hypertension,Y,Y,\r\n' +
  '10,J00-J06,J06,"Acute upper respiratory infections, multiple sites",J06,"Acute upper respiratory infections of multiple and unspecified sites",N,N,\r\n' +
  '10,J00-J06,J06,"Acute upper respiratory infections, multiple sites",J06.9,"Acute upper respiratory infection, unspecified",Y,Y,\r\n' +
  '15,O80-O84,O80,Single spontaneous delivery,O80.0,"Spontaneous vertex delivery",Y,Y,F\r\n' +
  '21,Z30-Z39,Z37,Outcome of delivery,Z37.0,Single live birth,Y,N,\r\n' +
  ',,,,,,,,\r\n' +
  '1,A00-A09,A09,x,BAD,"not a code",Y,Y,\r\n';

describe('ICD-10 MIT import', () => {
  it('reads the CSV layout: codes, descriptions with commas, validity flags, gender', () => {
    const r = mitFromTable(parseCsv(CSV));
    expect(r.columns).toEqual({ code: 'ICD10_Code', description: 'WHO_Full_Desc', clinical: 'Valid_ICD10_ClinicalUse', primary: 'Valid_ICD10_Primary', gender: 'Gender' });
    expect(r.rows.map((x) => x.code)).toEqual(['I10', 'J06', 'J06.9', 'O80.0', 'Z37.0']);
    expect(r.rows.find((x) => x.code === 'J06')).toMatchObject({ valid_clinical: false, valid_primary: false });
    expect(r.rows.find((x) => x.code === 'J06.9')?.description).toBe('Acute upper respiratory infection, unspecified');
    expect(r.rows.find((x) => x.code === 'O80.0')?.gender).toBe('F');
    expect(r.rows.find((x) => x.code === 'Z37.0')).toMatchObject({ valid_clinical: true, valid_primary: false });
    expect(r.skipped).toBe(1);
  });
  it('reads semicolon CSV and a title row above the headings', () => {
    const r = mitFromTable(parseCsv('ICD-10 MIT 2021\nCode;Description\nR51;Headache\n'));
    expect(r.rows).toEqual([{ code: 'R51', description: 'Headache', valid_clinical: true, valid_primary: true, gender: null }]);
  });
  it('reads .xlsx with shared and inline strings', () => {
    const sheet = '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Valid_ICD10_ClinicalUse</t></is></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c><c r="C2" t="inlineStr"><is><t>Y</t></is></c></row>' +
      '<row r="3"><c r="A3" t="inlineStr"><is><t>J06</t></is></c><c r="B3" t="inlineStr"><is><t>Upper resp. &amp; other</t></is></c><c r="C3" t="inlineStr"><is><t>N</t></is></c></row>' +
      '</sheetData></worksheet>';
    const shared = '<sst><si><t>ICD10_Code</t></si><si><r><t>WHO_Full</t></r><r><t>_Desc</t></r></si><si><t>I10</t></si><si><t>Essential (primary) hypertension</t></si></sst>';
    const bytes = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet), 'xl/sharedStrings.xml': strToU8(shared) });
    const r = mitFromTable(parseXlsx(bytes));
    expect(r.rows).toEqual([
      { code: 'I10', description: 'Essential (primary) hypertension', valid_clinical: true, valid_primary: true, gender: null },
      { code: 'J06', description: 'Upper resp. & other', valid_clinical: false, valid_primary: true, gender: null },
    ]);
  });
  it('explains a wrong file', () => {
    expect(() => mitFromTable(parseCsv('Name,Phone\nA,1\n'))).toThrow(/ICD10_Code/);
  });
  it('splits into batches', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
