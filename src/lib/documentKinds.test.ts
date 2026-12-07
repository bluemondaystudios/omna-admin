import { describe, expect, it } from 'vitest';
import { documentKindLabel, extensionFor, kindsFor } from './documentKinds';

describe('document kinds', () => {
  it('reception may only add administrative documents', () => {
    expect(kindsFor(false).map((k) => k.kind)).toEqual(['id_document', 'medical_aid_card', 'consent_form', 'authorisation_letter', 'ma_application', 'other_admin']);
    expect(kindsFor(true).length).toBe(14);
    expect(kindsFor(false).some((k) => k.kind === 'clinical_info_sheet')).toBe(false);   // clinicians only, as in is_clinical_kind()
  });
  it('labels and extensions', () => {
    expect(documentKindLabel('medical_aid_card')).toBe('Medical aid card');
    expect(extensionFor('application/pdf')).toBe('pdf');
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('text/html')).toBeNull();
  });
});
