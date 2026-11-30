// ICD-10 codes for notes and (later) invoice lines.
// COMMON_CODES is a starter list of frequent rehabilitation codes (physio, OT, speech, audiology), to speed up picking. It is NOT the full
// South African ICD-10 MIT: any correctly formed code can be typed, and the practice should check
// codes against the current MIT (medical aids reject codes that aren't specific enough).

export interface Icd10Code {
  code: string;
  label: string;
}

export const COMMON_CODES: Icd10Code[] = [
  // Spine
  { code: 'M54.5', label: 'Low back pain' },
  { code: 'M54.4', label: 'Lumbago with sciatica' },
  { code: 'M54.3', label: 'Sciatica' },
  { code: 'M54.2', label: 'Cervicalgia (neck pain)' },
  { code: 'M54.6', label: 'Pain in thoracic spine' },
  { code: 'M53.1', label: 'Cervicobrachial syndrome' },
  { code: 'M51.1', label: 'Lumbar and other intervertebral disc disorders with radiculopathy' },
  { code: 'M47.8', label: 'Other spondylosis' },
  { code: 'S13.4', label: 'Sprain and strain of cervical spine (whiplash)' },
  { code: 'S33.5', label: 'Sprain and strain of lumbar spine' },
  // Shoulder, elbow, wrist, hand
  { code: 'M75.1', label: 'Rotator cuff syndrome' },
  { code: 'M75.0', label: 'Adhesive capsulitis of shoulder (frozen shoulder)' },
  { code: 'M75.4', label: 'Impingement syndrome of shoulder' },
  { code: 'S43.4', label: 'Sprain and strain of shoulder joint' },
  { code: 'M77.1', label: 'Lateral epicondylitis (tennis elbow)' },
  { code: 'M77.0', label: 'Medial epicondylitis' },
  { code: 'G56.0', label: 'Carpal tunnel syndrome' },
  { code: 'M65.4', label: 'Radial styloid tenosynovitis (de Quervain)' },
  // Hip, knee, ankle, foot
  { code: 'M16.9', label: 'Coxarthrosis (hip osteoarthritis), unspecified' },
  { code: 'M17.9', label: 'Gonarthrosis (knee osteoarthritis), unspecified' },
  { code: 'M22.2', label: 'Patellofemoral disorders' },
  { code: 'S83.5', label: 'Sprain and strain involving cruciate ligament of knee' },
  { code: 'S83.4', label: 'Sprain and strain involving collateral ligament of knee' },
  { code: 'S83.2', label: 'Tear of meniscus, current' },
  { code: 'S93.4', label: 'Sprain and strain of ankle' },
  { code: 'M76.6', label: 'Achilles tendinitis' },
  { code: 'M72.2', label: 'Plantar fascial fibromatosis (plantar fasciitis)' },
  { code: 'S76.1', label: 'Injury of quadriceps muscle and tendon' },
  { code: 'S76.3', label: 'Injury of muscle and tendon of the posterior muscle group at thigh level (hamstring)' },
  // General musculoskeletal
  { code: 'M79.1', label: 'Myalgia' },
  { code: 'M62.8', label: 'Other specified disorders of muscle' },
  { code: 'M19.9', label: 'Arthrosis, unspecified' },
  { code: 'Z96.6', label: 'Presence of orthopaedic joint implants (after joint replacement)' },
  // Neurological
  { code: 'I69.4', label: 'Sequelae of stroke, not specified as haemorrhage or infarction' },
  { code: 'G81.9', label: 'Hemiplegia, unspecified' },
  { code: 'G20', label: "Parkinson's disease" },
  { code: 'G35', label: 'Multiple sclerosis' },
  { code: 'G57.0', label: 'Lesion of sciatic nerve' },
  { code: 'R26.8', label: 'Other and unspecified abnormalities of gait and mobility' },
  { code: 'I63.9', label: 'Cerebral infarction, unspecified (stroke)' },
  { code: 'S06.9', label: 'Intracranial injury, unspecified (traumatic brain injury)' },
  { code: 'G12.2', label: 'Motor neuron disease' },
  { code: 'F03', label: 'Unspecified dementia' },
  { code: 'G80.9', label: 'Cerebral palsy, unspecified' },
  // Respiratory and general recovery
  { code: 'J44.9', label: 'Chronic obstructive pulmonary disease, unspecified' },
  { code: 'U09.9', label: 'Post COVID-19 condition, unspecified' },
  { code: 'R53', label: 'Malaise and fatigue (deconditioning)' },
  { code: 'R29.6', label: 'Tendency to fall' },
  // Speech, language and swallowing
  { code: 'R13', label: 'Dysphagia' },
  { code: 'R47.0', label: 'Dysphasia and aphasia' },
  { code: 'R47.1', label: 'Dysarthria and anarthria' },
  { code: 'F80.9', label: 'Developmental disorder of speech and language, unspecified' },
  { code: 'P92.9', label: 'Feeding problem of newborn, unspecified' },
  // Hearing
  { code: 'H90.3', label: 'Sensorineural hearing loss, bilateral' },
  { code: 'H90.5', label: 'Sensorineural hearing loss, unspecified' },
  { code: 'H91.1', label: 'Presbycusis' },
  { code: 'H93.1', label: 'Tinnitus' },
  // Encounter codes
  { code: 'Z50.1', label: 'Other physical therapy' },
  { code: 'Z50.7', label: 'Occupational therapy and vocational rehabilitation' },
  { code: 'Z50.5', label: 'Speech therapy' },
  { code: 'Z01.1', label: 'Examination of ears and hearing' },
  { code: 'Z46.1', label: 'Fitting and adjustment of hearing aid' },
];

/** Upper-cases and tidies a typed code: "e11 9" or "e119" → "E11.9". Returns null if it isn't shaped like an ICD-10 code. */
export function normaliseCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s.]/g, '');
  const m = /^([A-Z]\d{2})(\d{1,2})?([+*])?$/.exec(raw);
  if (!m) return null;
  return m[1] + (m[2] ? '.' + m[2] : '') + (m[3] ?? '');
}

/** Codes from the common list matching what's typed (by code or words), best first. */
export function searchCodes(input: string, limit = 8): Icd10Code[] {
  const q = input.trim().toLowerCase();
  if (!q) return [];
  const asCode = normaliseCode(q)?.toLowerCase();
  const words = q.split(/\s+/);
  const scored = COMMON_CODES.map((c) => {
    const code = c.code.toLowerCase();
    const label = c.label.toLowerCase();
    let score = 0;
    if (asCode && code === asCode) score = 100;
    else if (code.startsWith(q.replace(/\s/g, ''))) score = 50;
    else if (words.every((w) => label.includes(w))) score = 10 + (label.startsWith(words[0]!) ? 5 : 0);
    return { c, score };
  }).filter((s) => s.score > 0);
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.c);
}

export function codeLabel(code: string): string | undefined {
  return COMMON_CODES.find((c) => c.code === code)?.label;
}
