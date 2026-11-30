// Funders and authorisations: how statuses and usage are worded, what needs attention, and the report's wording.
import { formatDate } from './dates';
import { disciplineLabel } from './disciplines';
import type { AuthStatus, AuthorisationUsage, FunderKind } from './types';

export const FUNDER_KINDS: { value: FunderKind; label: string }[] = [
  { value: 'medical_aid', label: 'Medical aid' },
  { value: 'case_manager', label: 'Case manager' },
  { value: 'insurer', label: 'Insurer' },
  { value: 'hospital', label: 'Hospital' },
  { value: 'employer', label: 'Employer' },
  { value: 'other', label: 'Other' },
];
export const funderKindLabel = (k: FunderKind) => FUNDER_KINDS.find((x) => x.value === k)?.label ?? k;

export const AUTH_STATUS: Record<AuthStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'grey' | 'blue' }> = {
  active: { label: 'Active', tone: 'green' },
  running_low: { label: 'Running low', tone: 'amber' },
  expiring: { label: 'Expiring soon', tone: 'amber' },
  used_up: { label: 'Used up', tone: 'red' },
  expired: { label: 'Expired', tone: 'grey' },
  not_started: { label: 'Not started', tone: 'blue' },
  cancelled: { label: 'Cancelled', tone: 'grey' },
};

/** Statuses someone should act on: ask the funder for more sessions or an extension. */
export const NEEDS_ATTENTION: AuthStatus[] = ['running_low', 'used_up', 'expiring'];

export function needsAttention(list: AuthorisationUsage[]): AuthorisationUsage[] {
  const order: Record<string, number> = { used_up: 0, running_low: 1, expiring: 2 };
  return list.filter((a) => NEEDS_ATTENTION.includes(a.status)).sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.valid_to.localeCompare(b.valid_to));
}

/** "6 of 10 sessions used · 4 left · to 31 Jan 2027" */
export function usageText(a: Pick<AuthorisationUsage, 'sessions_used' | 'sessions_authorised' | 'sessions_left' | 'valid_to'>): string {
  const left = a.sessions_left < 0 ? `${-a.sessions_left} over` : `${a.sessions_left} left`;
  return `${a.sessions_used} of ${a.sessions_authorised} sessions used · ${left} · to ${formatDate(a.valid_to)}`;
}

export const usageFraction = (a: Pick<AuthorisationUsage, 'sessions_used' | 'sessions_authorised'>) => Math.min(1, a.sessions_used / a.sessions_authorised);

/** The one-line headline for an authorisation: "Physiotherapy · Discovery Health · AUTH-123" */
export function authTitle(a: Pick<AuthorisationUsage, 'discipline' | 'funder_name' | 'reference'>): string {
  return [disciplineLabel(a.discipline) ?? a.discipline, a.funder_name, a.reference].filter(Boolean).join(' · ');
}

export function funderReportFileName(firstName: string, lastName: string, dateIso: string): string {
  const clean = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Funder-report-${[clean(firstName), clean(lastName)].filter(Boolean).join('-')}-${dateIso}.pdf`;
}

/** Total extra sessions asked for, in words: "6 physiotherapy and 4 speech therapy sessions" */
export function requestSummary(disciplines: Record<string, { request_sessions: number | null }>): string | null {
  const parts = Object.entries(disciplines)
    .filter(([, v]) => v.request_sessions && v.request_sessions > 0)
    .map(([d, v]) => `${v.request_sessions} ${(disciplineLabel(d) ?? d).toLowerCase()}`);
  if (parts.length === 0) return null;
  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${list} session${parts.length === 1 && Object.values(disciplines).find((v) => v.request_sessions)?.request_sessions === 1 ? '' : 's'}`;
}
