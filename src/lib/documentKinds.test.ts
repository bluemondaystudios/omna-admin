import { describe, expect, it } from 'vitest';
import { documentKindLabel, extensionFor, kindsFor } from './documentKinds';

describe('document kinds', () => {
  it('reception may only add administrative documents', () => {
    expect(kindsFor(false).map((k) => k.kind)).toEqual(['id_document', 'medical_aid_card', 'consent_form', 'other_admin']);
    expect(kindsFor(true).length).toBe(11);
  });
  it('labels and extensions', () => {
    expect(documentKindLabel('medical_aid_card')).toBe('Medical aid card');
    expect(extensionFor('application/pdf')).toBe('pdf');
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('text/html')).toBeNull();
  });
});
