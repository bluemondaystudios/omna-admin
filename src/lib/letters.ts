// Report letters to referring practitioners: wording that's the same on screen and on the PDF.
import { formatDate } from './dates';
import { betterDirection, formatScore, seriesTitle } from './progress';
import type { LetterKind, LetterScore, LetterSnapshot } from './types';

export const LETTER_KIND_LABELS: Record<LetterKind, string> = {
  progress: 'Progress report',
  discharge: 'Discharge report',
};

/** The sections the physio writes, in the order they're printed */
export const LETTER_SECTIONS = [
  { key: 'findings', label: 'Assessment findings', hint: 'What you found at assessment' },
  { key: 'treatment', label: 'Treatment provided', hint: 'E.g. manual therapy, dry needling, strengthening programme' },
  { key: 'progress', label: 'Progress', hint: 'How the patient has responded, in a few sentences' },
  { key: 'recommendations', label: 'Recommendations', hint: 'Plan from here, home programme, anything you ask of the doctor' },
] as const;

/** "Dear Dr Narotam" from "Dr A.H. Narotam"; "Dear Colleague" without a referrer */
export function salutation(name: string | null | undefined): string {
  if (!name || !name.trim()) return 'Dear Colleague';
  const m = /^(Dr|Prof|Mr|Mrs|Ms|Miss)\.?\s+(.+)$/i.exec(name.trim());
  if (!m) return `Dear ${name.trim()}`;
  const parts = m[2]!.split(/\s+/);
  return `Dear ${m[1]![0]!.toUpperCase()}${m[1]!.slice(1).toLowerCase()} ${parts[parts.length - 1]}`;
}

/** One row of the outcome table: measure, first, latest, change in words */
export function scoreRow(s: LetterScore): [string, string, string, string] {
  const unit = s.kind === 'rom' ? '°' : (s.unit ?? '');
  const first = `${formatScore(Number(s.first_value), unit)} (${formatDate(s.first_on)})`;
  const last = `${formatScore(Number(s.last_value), unit)} (${formatDate(s.last_on)})`;
  if (s.count < 2 || s.first_on === s.last_on) return [seriesTitle(s), first, '–', 'Measured once'];
  const delta = Math.round((Number(s.last_value) - Number(s.first_value)) * 10) / 10;
  const better = betterDirection(s);
  const size = formatScore(Math.abs(delta), unit === '°' || unit === '%' ? unit : '');
  const words = delta === 0 ? 'No change' : better ? ((delta < 0) === (better === 'lower') ? `Improved by ${size}` : `Worse by ${size}`) : `${delta > 0 ? 'Up' : 'Down'} ${size}`;
  return [seriesTitle(s), first, last, words];
}

/** "6 sessions (of 8 planned), 2 Nov 2026 to 30 Nov 2026" */
export function sessionsLine(plan: NonNullable<LetterSnapshot['plan']>): string {
  const n = plan.sessions_done;
  let out = `${n} session${n === 1 ? '' : 's'}`;
  if (plan.planned_sessions) out += ` (of ${plan.planned_sessions} planned)`;
  if (plan.first_visit && plan.last_visit) out += plan.first_visit === plan.last_visit ? `, on ${formatDate(plan.first_visit)}` : `, ${formatDate(plan.first_visit)} to ${formatDate(plan.last_visit)}`;
  return out;
}

export function letterFileName(kind: LetterKind, firstName: string, lastName: string, dateIso: string): string {
  const clean = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${kind === 'discharge' ? 'Discharge' : 'Progress'}-report-${[clean(firstName), clean(lastName)].filter(Boolean).join('-')}-${dateIso}.pdf`;
}

export function letterShareText(kind: LetterKind, snapshot: LetterSnapshot): string {
  const who = `${snapshot.patient.first_name} ${snapshot.patient.last_name}`;
  return `${salutation(snapshot.referrer?.name)}, please find attached my ${kind === 'discharge' ? 'discharge' : 'progress'} report for ${who}. Kind regards, ${snapshot.author?.name ?? snapshot.practice.practice_name}`;
}
