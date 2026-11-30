// The professions in a multidisciplinary team: how each is named in the app, as a service, and as a job title.
export type Discipline =
  | 'physiotherapy' | 'occupational_therapy' | 'speech_therapy' | 'audiology' | 'speech_audiology'
  | 'medicine' | 'dietetics' | 'psychology' | 'nursing' | 'other';

export const DISCIPLINES: { value: Discipline; label: string; service: string; title: string; short: string }[] = [
  { value: 'physiotherapy', label: 'Physiotherapy', service: 'physiotherapy', title: 'Physiotherapist', short: 'PT' },
  { value: 'occupational_therapy', label: 'Occupational therapy', service: 'occupational therapy', title: 'Occupational Therapist', short: 'OT' },
  { value: 'speech_therapy', label: 'Speech therapy', service: 'speech therapy', title: 'Speech Therapist', short: 'ST' },
  { value: 'audiology', label: 'Audiology', service: 'audiology', title: 'Audiologist', short: 'AUD' },
  { value: 'speech_audiology', label: 'Speech therapy & audiology', service: 'speech therapy and audiology', title: 'Speech Therapist & Audiologist', short: 'ST/AUD' },
  { value: 'medicine', label: 'Medicine', service: 'medical care', title: 'Medical Practitioner', short: 'MD' },
  { value: 'dietetics', label: 'Dietetics', service: 'dietetics', title: 'Dietitian', short: 'DT' },
  { value: 'psychology', label: 'Psychology', service: 'psychology', title: 'Psychologist', short: 'PSY' },
  { value: 'nursing', label: 'Nursing', service: 'nursing care', title: 'Nurse', short: 'RN' },
  { value: 'other', label: 'Other', service: 'therapy', title: 'Clinician', short: '' },
];

const find = (d: string | null | undefined) => DISCIPLINES.find((x) => x.value === d);

export const disciplineLabel = (d: string | null | undefined): string | null => find(d)?.label ?? null;

/** What's printed under a signature: the person's own job title, else their discipline's, else "Clinician". */
export function signatureTitle(jobTitle: string | null | undefined, discipline: string | null | undefined): string {
  return jobTitle?.trim() || find(discipline)?.title || 'Clinician';
}

/** "discharged from occupational therapy"; without a discipline, "discharged from our care". */
export function serviceName(discipline: string | null | undefined): string {
  return find(discipline)?.service ?? 'our care';
}

const SPEECH = ['speech_therapy', 'audiology', 'speech_audiology'];

/** Whether work in one discipline counts for the other: the same, or speech/audiology with the combined discipline. */
export function disciplinesOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a === b || (SPEECH.includes(a) && SPEECH.includes(b) && (a === 'speech_audiology' || b === 'speech_audiology'));
}
