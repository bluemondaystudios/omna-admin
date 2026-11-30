import { ageOn } from './saId';
import type { Patient } from './types';

/** "Thandi Mokoena", or "Thandi (Tee) Mokoena" with a preferred name. */
export function patientName(p: Pick<Patient, 'first_name' | 'last_name' | 'preferred_name'>): string {
  const pref = p.preferred_name && p.preferred_name.toLowerCase() !== p.first_name.toLowerCase() ? ` (${p.preferred_name})` : '';
  return `${p.first_name}${pref} ${p.last_name}`;
}

/** "46 yrs · Male", "8 months · Female", or what's known. */
export function ageSex(p: Pick<Patient, 'date_of_birth' | 'sex'>, todayIso: string): string {
  const parts: string[] = [];
  if (p.date_of_birth) {
    const years = ageOn(p.date_of_birth, todayIso);
    if (years >= 2) parts.push(`${years} yrs`);
    else {
      const [by, bm, bd] = p.date_of_birth.split('-').map(Number) as [number, number, number];
      const [y, m, d] = todayIso.split('-').map(Number) as [number, number, number];
      const months = Math.max(0, (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0));
      parts.push(`${months} month${months === 1 ? '' : 's'}`);
    }
  }
  if (p.sex) parts.push(p.sex[0]!.toUpperCase() + p.sex.slice(1));
  return parts.join(' · ');
}
