export type StaffRole = 'clinician' | 'reception';

export interface StaffProfile {
  display_name: string;
  role: StaffRole;
  is_admin: boolean;
  mfa_ok: boolean;
}

/** How a staff member's access is described on screen. */
export function roleLabel(p: Pick<StaffProfile, 'role' | 'is_admin'>): string {
  const base = p.role === 'clinician' ? 'Clinician' : 'Reception';
  return p.is_admin ? `${base} · Admin` : base;
}

/** Clinical notes, the clinical summary and clinical documents are for clinicians only. */
export function canSeeClinical(p: Pick<StaffProfile, 'role'> | null | undefined): boolean {
  return p?.role === 'clinician';
}
