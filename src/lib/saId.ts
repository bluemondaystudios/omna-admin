// South African ID numbers: YYMMDD SSSS C A Z (13 digits). SSSS 0000-4999 female, 5000-9999 male.
// C: 0 SA citizen, 1 permanent resident. Z: Luhn check digit.

export interface SaIdInfo {
  dateOfBirth: string; // ISO yyyy-mm-dd
  sex: 'female' | 'male';
  citizen: boolean;
}

function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Reads a SA ID number. Returns null if it isn't a valid one. `today` decides the century (people aren't born in the future). */
export function parseSaId(input: string, today = new Date()): SaIdInfo | null {
  const id = input.replace(/\s/g, '');
  if (!/^\d{13}$/.test(id) || !luhnOk(id)) return null;
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  const thisYY = today.getFullYear() % 100;
  const century = yy > thisYY ? 1900 : 2000;
  const year = century + yy;
  const date = new Date(Date.UTC(year, mm - 1, dd));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) return null;
  const citizenDigit = id[10];
  if (citizenDigit !== '0' && citizenDigit !== '1') return null;
  return {
    dateOfBirth: `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
    sex: Number(id.slice(6, 10)) < 5000 ? 'female' : 'male',
    citizen: citizenDigit === '0',
  };
}

/** Age in whole years on `onDate` (ISO dates). */
export function ageOn(dateOfBirth: string, onDate: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number) as [number, number, number];
  const [y, m, d] = onDate.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
