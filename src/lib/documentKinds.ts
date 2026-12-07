import type { DocumentKind } from './types';

export const DOCUMENT_KINDS: { kind: DocumentKind; label: string; clinical: boolean }[] = [
  { kind: 'id_document', label: 'ID or passport', clinical: false },
  { kind: 'medical_aid_card', label: 'Medical aid card', clinical: false },
  { kind: 'consent_form', label: 'Consent form', clinical: false },
  { kind: 'authorisation_letter', label: 'Authorisation letter', clinical: false },
  { kind: 'ma_application', label: 'Medical aid application', clinical: false },
  { kind: 'other_admin', label: 'Other (admin)', clinical: false },
  { kind: 'clinical_info_sheet', label: 'Clinical information sheet', clinical: true },
  { kind: 'lab_result', label: 'Lab result', clinical: true },
  { kind: 'referral_letter', label: 'Referral letter', clinical: true },
  { kind: 'script', label: 'Script', clinical: true },
  { kind: 'scanned_note', label: 'Scanned notes', clinical: true },
  { kind: 'imaging', label: 'X-ray or scan report', clinical: true },
  { kind: 'sick_note', label: 'Sick note', clinical: true },
  { kind: 'other_clinical', label: 'Other (clinical)', clinical: true },
];

export function documentKindLabel(kind: DocumentKind): string {
  return DOCUMENT_KINDS.find((k) => k.kind === kind)?.label ?? kind;
}

/** Kinds this person may add: reception only administrative ones. Mirrors add_document() in the database. */
export function kindsFor(canSeeClinical: boolean) {
  return DOCUMENT_KINDS.filter((k) => canSeeClinical || !k.clinical);
}

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/** File extension used in storage, from the file's type. Null if the type isn't accepted. */
export function extensionFor(mime: string): string | null {
  const map: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };
  return map[mime] ?? null;
}
