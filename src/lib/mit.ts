// Reads the South African ICD-10 Master Industry Table (MIT) as published by the National Department of Health,
// from CSV or Excel (.xlsx), into rows for import_icd10_codes(). Columns are found by name, so small layout changes
// between editions don't matter. Expected names (from the DoH layout guide): ICD10_Code, WHO_Full_Desc,
// Valid_ICD10_ClinicalUse, Valid_ICD10_Primary, Gender. Other files with "code" and "description" columns also work.

import { unzipSync, strFromU8 } from 'fflate';

export interface MitRow {
  code: string;
  description: string;
  valid_clinical: boolean;
  valid_primary: boolean;
  gender: string | null;
}

export interface MitResult {
  rows: MitRow[];
  skipped: number;
  columns: { code: string; description: string; clinical: string | null; primary: string | null; gender: string | null };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Splits CSV text into rows of cells (quotes, doubled quotes, commas or semicolons, CRLF). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  // Semicolons or commas: whichever is more common in the first few lines (a title row may have neither)
  const head = src.split(/\r?\n/).slice(0, 5).join('\n');
  const delim = (head.match(/;/g)?.length ?? 0) > (head.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

const textOf = (xml: string) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Reads the first worksheet of an .xlsx file into rows of cells. */
export function parseXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'xl/sharedStrings.xml' || f.name.startsWith('xl/worksheets/sheet') || f.name === 'xl/workbook.xml' });
  const shared = files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!)) : [];
  const sheetName = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))[0];
  if (!sheetName) throw new Error("That Excel file has no worksheet I can read.");
  const xml = strFromU8(files[sheetName]!);
  const rows: string[][] = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1]!.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!;
      const body = c[2] ?? '';
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /t="(\w+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(body);
      else if (v !== undefined) value = decode(v);
      row[ref ? colIndex(ref) : row.length] = value;
    }
    const filled = Array.from(row, (v) => v ?? '');
    if (filled.some((v) => v.trim() !== '')) rows.push(filled);
  }
  return rows;
}

const yes = (v: string | undefined, fallback: boolean) => {
  const t = (v ?? '').trim().toLowerCase();
  if (t === '') return fallback;
  return t === 'y' || t === 'yes' || t === 'true' || t === '1';
};

/** Turns table rows (first row = headings) into MIT rows. Throws a plain-language error when the columns aren't there. */
export function mitFromTable(table: string[][]): MitResult {
  // The heading row is the first row that has a code column (some files have a title row first)
  const headerAt = table.findIndex((r) => r.some((h) => ['icd10code', 'code'].includes(norm(h))));
  if (headerAt === -1) throw new Error("I couldn't find a column called ICD10_Code (or Code). Check you chose the ICD-10 MIT file.");
  const header = table[headerAt]!.map((h) => h.trim());
  const find = (test: (n: string) => boolean) => {
    const i = header.findIndex((h) => test(norm(h)));
    return i === -1 ? null : i;
  };
  const code = find((n) => n === 'icd10code') ?? find((n) => n === 'code');
  const desc = find((n) => n === 'whofulldesc') ?? find((n) => n === 'description') ?? find((n) => n.includes('desc') && !/chapter|group|3code|block/.test(n));
  if (code === null || desc === null) throw new Error("I couldn't find the description column (WHO_Full_Desc). Check you chose the ICD-10 MIT file.");
  const clinical = find((n) => n.includes('clinicaluse'));
  const primary = find((n) => n.includes('primary'));
  const gender = find((n) => n === 'gender');

  const rows: MitRow[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const r of table.slice(headerAt + 1)) {
    const c = (r[code] ?? '').trim().toUpperCase();
    const d = (r[desc] ?? '').trim();
    if (!/^[A-Z]\d{2}(\.\d{1,2})?[+*]?$/.test(c) || !d || seen.has(c)) {
      skipped++;
      continue;
    }
    seen.add(c);
    const g = gender === null ? '' : (r[gender] ?? '').trim().toUpperCase();
    rows.push({
      code: c,
      description: d,
      valid_clinical: clinical === null ? true : yes(r[clinical], true),
      valid_primary: primary === null ? true : yes(r[primary], true),
      gender: g === 'M' || g === 'F' ? g : null,
    });
  }
  if (rows.length === 0) throw new Error('No ICD-10 codes found in that file.');
  return {
    rows,
    skipped,
    columns: { code: header[code]!, description: header[desc]!, clinical: clinical === null ? null : header[clinical]!, primary: primary === null ? null : header[primary]!, gender: gender === null ? null : header[gender]! },
  };
}

export async function readMitFile(file: File): Promise<MitResult> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return mitFromTable(parseXlsx(new Uint8Array(await file.arrayBuffer())));
  if (name.endsWith('.csv') || name.endsWith('.txt')) return mitFromTable(parseCsv(await file.text()));
  if (name.endsWith('.xls')) throw new Error('That is an old-style Excel file (.xls). Open it in Excel and save it as .xlsx or .csv, then try again.');
  throw new Error('Choose the ICD-10 MIT as a .csv or .xlsx file.');
}

/** Batches for upload (the database takes the list in parts). */
export function batches<T>(items: T[], size = 2000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
