import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { requireSupabase } from './supabase';
import { searchTerms } from './search';
import { compressPhoto } from './images';
import { extensionFor, MAX_UPLOAD_BYTES } from './documentKinds';
import type { AuthorisationInput, AuthorisationUsage, CaseAuthInput, CaseInput, CaseRow, Funder, FunderReport } from './types';
import type { ActionInput, CaseConference, LetterKind, LetterTextKey, MyAction, Referrer, ReportLetter } from './types';
import type { Exercise, HomeProgramme, MeasureInput, PlanStatus, ProgrammeItem, TreatmentPlan } from './types';
import type { AccessLogEntry, Appointment, BillingItem, Expense, Claim, ClinicalNote, ClinicalRecord, DocumentKind, Encounter, InvoiceBalance, InvoiceLine, InvoiceWithDetails, Membership, Patient, PatientDocument, Payment, PracticeSettings, Scheme, StaffMember } from './types';
import type { Icd10Code } from './icd10';
import { batches, type MitRow } from './mit';
import { receiptPath } from './receipts';
import type { StaffRole } from './roles';

const PATIENT_COLUMNS =
  'id,file_no,first_name,last_name,preferred_name,id_number,passport_no,date_of_birth,sex,phone,alt_phone,email,address,language,next_of_kin_name,next_of_kin_phone,next_of_kin_relationship,admin_notes,referrer_id,town,payment_type,cash_rate_cents,archived,created_at,updated_at';

// ---------------------------------------------------------------------------
// Patients
// ---------------------------------------------------------------------------

/** Search patients (every typed word must match), or the most recently updated ones when nothing is typed. */
export function usePatientSearch(text: string, { archived = false, limit = 50 } = {}) {
  const terms = searchTerms(text);
  return useQuery({
    queryKey: ['patients', 'search', terms, archived, limit],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = requireSupabase().from('patients').select(PATIENT_COLUMNS).eq('archived', archived);
      for (const t of terms) q = q.ilike('search_text', `%${t}%`);
      const { data, error } = await q.order('updated_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return data as Patient[];
    },
  });
}

export function useArchivedCount() {
  return useQuery({
    queryKey: ['patients', 'archived-count'],
    queryFn: async () => {
      const { count, error } = await requireSupabase().from('patients').select('id', { count: 'exact', head: true }).eq('archived', true);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function usePatient(id: string | undefined) {
  return useQuery({
    queryKey: ['patients', 'one', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('patients').select(PATIENT_COLUMNS).eq('id', id!).single();
      if (error) throw error;
      return data as Patient;
    },
  });
}

export type PatientInput = Omit<Patient, 'id' | 'file_no' | 'archived' | 'created_at' | 'updated_at'> & { file_no?: string | null };

export function useSavePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<PatientInput> & { id?: string; archived?: boolean }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('patients').update(values).eq('id', id) : sb.from('patients').insert(values);
      const { data, error } = await q.select(PATIENT_COLUMNS).single();
      if (error) throw error;
      return data as Patient;
    },
    onSuccess: (p) => {
      qc.setQueryData(['patients', 'one', p.id], p);
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Medical aid
// ---------------------------------------------------------------------------

export function useSchemes() {
  return useQuery({
    queryKey: ['schemes'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('schemes').select('id,name,active').order('name');
      if (error) throw error;
      return data as Scheme[];
    },
  });
}

export function useAddScheme() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const { data, error } = await requireSupabase().from('schemes').insert({ name: name.trim() }).select('id,name,active').single();
      if (error) throw error;
      return data as Scheme;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schemes'] }),
  });
}

export function useMemberships(patientId: string | undefined) {
  return useQuery({
    queryKey: ['memberships', patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from('medical_aid_memberships')
        .select('*')
        .eq('patient_id', patientId!)
        .order('valid_to', { ascending: false, nullsFirst: true })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as Membership[];
    },
  });
}

export type MembershipInput = Omit<Membership, 'id' | 'created_at'>;

export function useSaveMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<MembershipInput> & { id?: string; patient_id: string }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('medical_aid_memberships').update(values).eq('id', id) : sb.from('medical_aid_memberships').insert(values);
      const { data, error } = await q.select('*').single();
      if (error) throw error;
      return data as Membership;
    },
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: ['memberships', m.patient_id] });
    },
  });
}

// ---------------------------------------------------------------------------
// Documents (registered with add_document(), then uploaded to the private bucket)
// ---------------------------------------------------------------------------

export function usePatientDocuments(patientId: string | undefined) {
  return useQuery({
    queryKey: ['documents', patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('patient_documents', { p_patient_id: patientId });
      if (error) throw error;
      return data as PatientDocument[];
    },
  });
}

export interface UploadInput {
  patientId: string;
  kind: DocumentKind;
  title: string;
  documentDate: string | null;
  file: File;
}

/** Photos are compressed to JPEG; PDFs go up as they are. */
export async function prepareUpload(file: File): Promise<{ blob: Blob; mime: string }> {
  if (file.type.startsWith('image/')) {
    const blob = await compressPhoto(file);
    return { blob, mime: 'image/jpeg' };
  }
  if (file.type === 'application/pdf') {
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('That PDF is larger than 15 MB. Scan it at a lower resolution and try again.');
    return { blob: file, mime: 'application/pdf' };
  }
  throw new Error('Choose a photo or a PDF.');
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ patientId, kind, title, documentDate, file }: UploadInput) => {
      const sb = requireSupabase();
      const { blob, mime } = await prepareUpload(file);
      const id = crypto.randomUUID();
      const { data, error } = await sb.rpc('add_document', {
        p_id: id, p_patient_id: patientId, p_encounter_id: null, p_kind: kind, p_title: title,
        p_document_date: documentDate, p_extension: extensionFor(mime), p_mime_type: mime, p_size_bytes: blob.size,
      });
      if (error) throw error;
      const doc = data as PatientDocument;
      const up = await sb.storage.from('patient-files').upload(doc.storage_path, blob, { contentType: mime, upsert: false });
      if (up.error) throw new Error(`The document was registered but the file didn't upload (${up.error.message}). Use "Upload again" on it.`);
      return doc;
    },
    onSettled: (_d, _e, v) => void qc.invalidateQueries({ queryKey: ['documents', v.patientId] }),
  });
}

/** Retry the file upload for a document whose upload failed earlier. */
export async function reuploadDocument(doc: PatientDocument, file: File) {
  const { blob, mime } = await prepareUpload(file);
  if (mime !== doc.mime_type) throw new Error(`Choose a ${doc.mime_type === 'application/pdf' ? 'PDF' : 'photo'}, like the original.`);
  const { error } = await requireSupabase().storage.from('patient-files').upload(doc.storage_path, blob, { contentType: mime, upsert: false });
  if (error) throw error;
}

/** Logs the access, then returns a short-lived link to the file (null if the file never finished uploading). */
export async function openDocumentUrl(doc: PatientDocument): Promise<string | null> {
  const sb = requireSupabase();
  const log = await sb.rpc('log_document_open', { p_document_id: doc.id });
  if (log.error) throw log.error;
  const { data, error } = await sb.storage.from('patient-files').createSignedUrl(doc.storage_path, 120);
  if (error) {
    if (/not found/i.test(error.message)) return null;
    throw error;
  }
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Settings and staff
// ---------------------------------------------------------------------------

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('practice_settings').select('*').single();
      if (error) throw error;
      return data as PracticeSettings;
    },
  });
}

export function usePrefixLocks() {
  return useQuery({
    queryKey: ['settings', 'prefix-locks'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('prefixes_locked');
      if (error) throw error;
      const row = ((data as { file_prefix_locked: boolean; invoice_prefix_locked: boolean }[] | null) ?? [])[0];
      return row ?? { file_prefix_locked: true, invoice_prefix_locked: true };
    },
  });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: Partial<PracticeSettings>) => {
      const { data, error } = await requireSupabase().from('practice_settings').update(values).eq('id', 1).select('*').single();
      if (error) throw error;
      return data as PracticeSettings;
    },
    onSuccess: (s) => {
      qc.setQueryData(['settings'], s);
      void qc.invalidateQueries({ queryKey: ['idle-minutes'] });
    },
  });
}

export function useStaffList() {
  return useQuery({
    queryKey: ['staff'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('staff_list');
      if (error) throw error;
      return data as StaffMember[];
    },
  });
}

export function useAddStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { email: string; display_name: string; role: StaffRole; is_admin: boolean; hpcsa_no: string | null; discipline: string | null; job_title: string | null }) => {
      const { error } = await requireSupabase().rpc('add_staff', {
        p_email: v.email, p_display_name: v.display_name, p_role: v.role, p_is_admin: v.is_admin, p_hpcsa_no: v.hpcsa_no, p_discipline: v.discipline, p_job_title: v.job_title,
      });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['staff'] }),
  });
}

export function useUpdateStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ user_id, ...values }: Partial<Pick<StaffMember, 'display_name' | 'role' | 'is_admin' | 'hpcsa_no' | 'active' | 'discipline' | 'job_title'>> & { user_id: string }) => {
      const { data, error } = await requireSupabase().from('staff').update(values).eq('user_id', user_id).select('user_id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("That change wasn't saved: only an admin can change staff.");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff'] });
      void qc.invalidateQueries({ queryKey: ['whoami'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Visits (encounters): any staff member can record one; notes hang off them
// ---------------------------------------------------------------------------

export function useEncounters(patientId: string | undefined) {
  return useQuery({
    queryKey: ['encounters', patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('encounters').select('*').eq('patient_id', patientId!).order('seen_at', { ascending: false });
      if (error) throw error;
      return data as Encounter[];
    },
  });
}

/** Today's visits across all patients, for the Today screen. */
export function useTodaysEncounters(dayStartIso: string, dayEndIso: string) {
  return useQuery({
    queryKey: ['encounters', 'today', dayStartIso],
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from('encounters')
        .select('*,patients(first_name,last_name,preferred_name,file_no)')
        .gte('seen_at', dayStartIso)
        .lt('seen_at', dayEndIso)
        .order('seen_at', { ascending: false });
      if (error) throw error;
      return data as (Encounter & { patients: Pick<Patient, 'first_name' | 'last_name' | 'preferred_name' | 'file_no'> | null })[];
    },
  });
}

export function useSaveEncounter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<Omit<Encounter, 'created_at'>> & { patient_id: string }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('encounters').update(values).eq('id', id) : sb.from('encounters').insert(values);
      const { data, error } = await q.select('*').single();
      if (error) throw error;
      return data as Encounter;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['encounters'] }),
  });
}

// ---------------------------------------------------------------------------
// Clinical record: clinicians only, through logged database functions
// ---------------------------------------------------------------------------

/** Opening the clinical record is logged in the access log (each load). */
export function useClinicalRecord(patientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['clinical', patientId],
    enabled: !!patientId && enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false, // every load is an access-log entry: don't add noise
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('patient_clinical_record', { p_patient_id: patientId });
      if (error) throw error;
      return data as ClinicalRecord;
    },
  });
}

export function useSaveClinicalSummary() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { patientId: string; allergies: string; chronic_conditions: string; current_medication: string }) => {
      const { error } = await requireSupabase().rpc('save_clinical_summary', {
        p_patient_id: v.patientId, p_allergies: v.allergies, p_chronic_conditions: v.chronic_conditions, p_current_medication: v.current_medication,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export interface NoteInput {
  noteId: string | null;
  patientId: string;
  encounterId: string | null;
  body: string;
  icd10: string[];
  amendsNoteId: string | null;
}

export function useSaveNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: NoteInput & { sign?: boolean }) => {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('save_note', {
        p_note_id: v.noteId, p_patient_id: v.patientId, p_encounter_id: v.encounterId, p_body: v.body, p_icd10_codes: v.icd10, p_amends_note_id: v.amendsNoteId,
      });
      if (error) throw error;
      let note = data as ClinicalNote;
      if (v.sign) {
        const signed = await sb.rpc('sign_note', { p_note_id: note.id });
        if (signed.error) throw signed.error;
        note = signed.data as ClinicalNote;
      }
      return note;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useDeleteDraftNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { noteId: string; patientId: string }) => {
      const { error } = await requireSupabase().rpc('delete_draft_note', { p_note_id: v.noteId });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

// ---------------------------------------------------------------------------
// Treatment plans and outcome scores (clinical: through logged database functions)
// ---------------------------------------------------------------------------

export interface PlanInput {
  id: string | null;
  patientId: string;
  condition: string;
  icd10: string[];
  goals: string;
  plannedSessions: number | null;
  startedOn: string;
  referrerId: string | null;
  discipline?: string | null;
}

export function useSavePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: PlanInput) => {
      const { data, error } = await requireSupabase().rpc('save_plan', {
        p_id: v.id, p_patient_id: v.patientId, p_condition: v.condition, p_icd10_codes: v.icd10, p_goals: v.goals,
        p_planned_sessions: v.plannedSessions, p_started_on: v.startedOn, p_referrer_id: v.referrerId, p_discipline: v.discipline ?? null,
      });
      if (error) throw error;
      return data as TreatmentPlan;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useSetPlanStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; patientId: string; status: PlanStatus; summary?: string; endedOn?: string }) => {
      const { data, error } = await requireSupabase().rpc('set_plan_status', {
        p_id: v.id, p_status: v.status, p_outcome_summary: v.summary ?? null, p_ended_on: v.endedOn ?? null,
      });
      if (error) throw error;
      return data as TreatmentPlan;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useAddMeasures() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { patientId: string; planId: string | null; measuredOn: string; measures: MeasureInput[] }) => {
      const { data, error } = await requireSupabase().rpc('add_measures', {
        p_patient_id: v.patientId, p_plan_id: v.planId, p_measured_on: v.measuredOn, p_measures: v.measures,
      });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useDeleteMeasure() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; patientId: string }) => {
      const { error } = await requireSupabase().rpc('delete_measure', { p_id: v.id });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

// ---------------------------------------------------------------------------
// Exercise library (clinicians) and home exercise programmes (clinical: logged functions)
// Pictures live in the private 'exercise-images' bucket as {exercise_id}.jpg
// ---------------------------------------------------------------------------

export function useExercises(enabled = true) {
  return useQuery({
    queryKey: ['exercises'],
    enabled,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('exercises').select('*').order('name');
      if (error) throw error;
      return data as Exercise[];
    },
  });
}

export type ExerciseInput = Pick<Exercise, 'name' | 'body_area' | 'instructions' | 'default_sets' | 'default_reps' | 'default_hold_seconds' | 'default_frequency' | 'active'>;

/** Uploads the picture (if any) first, then saves the exercise. New exercises get their id on the device. */
export function useSaveExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values, photo }: { id?: string; values: ExerciseInput; photo: Blob | null }) => {
      const sb = requireSupabase();
      const exerciseId = id ?? crypto.randomUUID();
      const row: Partial<Exercise> = { ...values };
      if (photo) {
        const path = `${exerciseId}.jpg`;
        const up = await sb.storage.from('exercise-images').upload(path, photo, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw up.error;
        row.image_path = path;
      }
      const { error } = id ? await sb.from('exercises').update(row).eq('id', id) : await sb.from('exercises').insert({ id: exerciseId, ...row });
      if (error) throw error;
      return exerciseId;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exercises'] });
      void qc.invalidateQueries({ queryKey: ['exercise-image'] });
    },
  });
}

export function useAddExercises() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: Omit<ExerciseInput, 'active'>[]) => {
      if (rows.length === 0) return 0;
      const { error } = await requireSupabase().from('exercises').insert(rows);
      if (error) throw error;
      return rows.length;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['exercises'] }),
  });
}

export function useExerciseImageUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['exercise-image', path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await requireSupabase().storage.from('exercise-images').createSignedUrl(path!, 3600);
      if (error) {
        if (/not found/i.test(error.message)) return null;
        throw error;
      }
      return data.signedUrl;
    },
  });
}

/** Pictures for the PDF, as data URLs. A picture that can't be downloaded is left out, not fatal. */
export async function exerciseImagesForPdf(paths: string[]): Promise<Record<string, string>> {
  const sb = requireSupabase();
  const out: Record<string, string> = {};
  await Promise.all([...new Set(paths)].map(async (p) => {
    const { data, error } = await sb.storage.from('exercise-images').download(p);
    if (error || !data) return;
    out[p] = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(data);
    });
  }));
  return out;
}

export function useSaveProgramme() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string | null; patientId: string; planId: string | null; title: string; notes: string; items: ProgrammeItem[] }) => {
      const { data, error } = await requireSupabase().rpc('save_programme', {
        p_id: v.id, p_patient_id: v.patientId, p_plan_id: v.planId, p_title: v.title, p_notes: v.notes, p_items: v.items,
      });
      if (error) throw error;
      return data as HomeProgramme;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useSetProgrammeStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; patientId: string; status: HomeProgramme['status'] }) => {
      const { error } = await requireSupabase().rpc('set_programme_status', { p_id: v.id, p_status: v.status });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

/** Logs that the programme left the app (shared or downloaded). */
export async function recordProgrammeShared(id: string): Promise<void> {
  const { error } = await requireSupabase().rpc('record_programme_shared', { p_id: id });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Referring practitioners (any staff) and report letters (clinical: logged functions)
// ---------------------------------------------------------------------------

export function useReferrers() {
  return useQuery({
    queryKey: ['referrers'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('referrers').select('*').order('name');
      if (error) throw error;
      return data as Referrer[];
    },
  });
}

export type ReferrerInput = Pick<Referrer, 'name' | 'profession' | 'practice' | 'practice_no' | 'phone' | 'email' | 'address' | 'active'>;

export function useSaveReferrer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: ReferrerInput }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('referrers').update(values).eq('id', id) : sb.from('referrers').insert(values);
      const { data, error } = await q.select('*').single();
      if (error) throw error;
      return data as Referrer;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['referrers'] }),
  });
}

export function useCreateLetter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { patientId: string; planId: string | null; kind: LetterKind; referrerId: string | null; letterDate: string; text: Partial<Record<LetterTextKey, string>>; includeScores: boolean }) => {
      const { data, error } = await requireSupabase().rpc('create_report_letter', {
        p_patient_id: v.patientId, p_plan_id: v.planId, p_kind: v.kind, p_referrer_id: v.referrerId, p_letter_date: v.letterDate,
        p_text: v.text, p_include_scores: v.includeScores,
      });
      if (error) throw error;
      return data as ReportLetter;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

/** Logs that a letter left the app (shared or downloaded). */
export async function recordLetterSent(id: string): Promise<void> {
  const { error } = await requireSupabase().rpc('record_letter_sent', { p_id: id });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Case conferences and team actions (clinical: logged functions)
// ---------------------------------------------------------------------------

export interface ConferenceInput {
  id: string | null;
  patientId: string;
  heldOn: string;
  attendees: string[];
  others: string;
  discussion: string;
  decisions: string;
  actions: ActionInput[];
}

/** Saves the draft; with finalise, then makes it permanent. Returns the conference id. */
export function useSaveConference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: ConferenceInput & { finalise?: boolean }) => {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('save_conference', {
        p_id: v.id, p_patient_id: v.patientId, p_held_on: v.heldOn, p_attendees: v.attendees, p_others: v.others,
        p_discussion: v.discussion, p_decisions: v.decisions, p_actions: v.actions,
      });
      if (error) throw error;
      const id = (data as CaseConference).id;
      if (v.finalise) {
        const f = await sb.rpc('finalise_conference', { p_id: id });
        if (f.error) throw f.error;
      }
      return id;
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] });
      void qc.invalidateQueries({ queryKey: ['my-actions'] });
    },
  });
}

export function useDeleteDraftConference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; patientId: string }) => {
      const { error } = await requireSupabase().rpc('delete_draft_conference', { p_id: v.id });
      if (error) throw error;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

export function useSetActionDone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; patientId: string; done: boolean }) => {
      const { error } = await requireSupabase().rpc('set_action_done', { p_id: v.id, p_done: v.done });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] });
      void qc.invalidateQueries({ queryKey: ['my-actions'] });
    },
  });
}

/** The signed-in clinician's open actions (logged when there are any), for Today. */
export function useMyOpenActions(enabled: boolean) {
  return useQuery({
    queryKey: ['my-actions'],
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('my_open_actions');
      if (error) throw error;
      return data as MyAction[];
    },
  });
}

// ---------------------------------------------------------------------------
// Funders and authorisations (administrative: any staff) and funder reports (clinical)
// ---------------------------------------------------------------------------

export function useFunders() {
  return useQuery({
    queryKey: ['funders'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('funders').select('*').order('name');
      if (error) throw error;
      return data as Funder[];
    },
  });
}

export type FunderInput = Pick<Funder, 'name' | 'kind' | 'contact_person' | 'phone' | 'email' | 'notes' | 'active'>;

export function useSaveFunder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: FunderInput }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('funders').update(values).eq('id', id) : sb.from('funders').insert(values);
      const { data, error } = await q.select('*').single();
      if (error) throw error;
      return data as Funder;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['funders'] });
      void qc.invalidateQueries({ queryKey: ['authorisations'] });
    },
  });
}

/** Authorisations with sessions used and a status: one patient's, or everyone's (patientId null). */
export function useAuthorisations(patientId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['authorisations', patientId ?? 'all'],
    enabled,
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('authorisation_usage', { p_patient_id: patientId });
      if (error) throw error;
      return data as AuthorisationUsage[];
    },
  });
}

export function useSaveAuthorisation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: AuthorisationInput }) => {
      const sb = requireSupabase();
      const { error } = id ? await sb.from('authorisations').update(values).eq('id', id) : await sb.from('authorisations').insert(values);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['authorisations'] }),
  });
}

/** Authorisations are never deleted: cancelled with a reason (e.g. captured twice). */
export function useCancelAuthorisation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data, error } = await requireSupabase().from('authorisations').update({ cancelled_at: new Date().toISOString(), cancel_reason: reason }).eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error("That authorisation wasn't cancelled. Try again.");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['authorisations'] }),
  });
}

export interface FunderReportText {
  summary: string;
  recommendations: string;
  disciplines: Record<string, { progress: string; request_sessions: number | null }>;
}

export function useCreateFunderReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { patientId: string; funderId: string; periodFrom: string; periodTo: string; text: FunderReportText }) => {
      const { data, error } = await requireSupabase().rpc('create_funder_report', {
        p_patient_id: v.patientId, p_funder_id: v.funderId, p_period_from: v.periodFrom, p_period_to: v.periodTo, p_text: v.text,
      });
      if (error) throw error;
      return data as FunderReport;
    },
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['clinical', v.patientId] }),
  });
}

/** Logs that a funder report left the app (shared or downloaded). */
export async function recordFunderReportSent(id: string): Promise<void> {
  const { error } = await requireSupabase().rpc('record_funder_report_sent', { p_id: id });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Access log (admins): who looked at clinical information
// ---------------------------------------------------------------------------

export function useAccessLog(patientId?: string, limit = 200) {
  return useQuery({
    queryKey: ['access-log', patientId ?? 'all', limit],
    queryFn: async () => {
      let q = requireSupabase().from('access_log').select('id,at,actor,patient_id,action,detail,patients(first_name,last_name,file_no)');
      if (patientId) q = q.eq('patient_id', patientId);
      const { data, error } = await q.order('at', { ascending: false }).limit(limit);
      if (error) throw error;
      return data as unknown as AccessLogEntry[];
    },
  });
}

// ---------------------------------------------------------------------------
// Billing: invoices, lines, payments, claims
// ---------------------------------------------------------------------------

const BALANCE_ORDER = { column: 'issue_date', ascending: false, nullsFirst: true } as const;

export function useInvoiceBalances() {
  return useQuery({
    queryKey: ['invoices', 'balances'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('invoice_balances').select('*')
        .order(BALANCE_ORDER.column, { ascending: false, nullsFirst: true }).order('number', { ascending: false, nullsFirst: true });
      if (error) throw error;
      return data as InvoiceBalance[];
    },
  });
}

export function usePatientInvoices(patientId: string | undefined) {
  return useQuery({
    queryKey: ['invoices', 'patient', patientId],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('invoice_balances').select('*').eq('patient_id', patientId!)
        .order('issue_date', { ascending: false, nullsFirst: true });
      if (error) throw error;
      return data as InvoiceBalance[];
    },
  });
}

export function useInvoice(id: string | undefined) {
  return useQuery({
    queryKey: ['invoices', 'one', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('invoices').select('*,invoice_lines(*),payments(*),claims(*)').eq('id', id!).single();
      if (error) throw error;
      const inv = data as InvoiceWithDetails;
      inv.invoice_lines.sort((a, b) => a.position - b.position);
      inv.payments.sort((a, b) => a.paid_on.localeCompare(b.paid_on) || a.created_at.localeCompare(b.created_at));
      inv.claims.sort((a, b) => a.submitted_on.localeCompare(b.submitted_on));
      return inv;
    },
  });
}

export interface DraftInput {
  id?: string;
  patient_id: string;
  encounter_id: string | null;
  bill_to: 'patient' | 'medical_aid';
  membership_id: string | null;
  notes: string | null;
  lines: Omit<InvoiceLine, 'id' | 'invoice_id' | 'amount_cents'>[];
}

/** Saves a draft: the invoice row, then its lines replaced as a whole. The database works out the totals. */
export function useSaveDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, lines, ...head }: DraftInput) => {
      const sb = requireSupabase();
      const q = id ? sb.from('invoices').update(head).eq('id', id) : sb.from('invoices').insert(head);
      const { data, error } = await q.select('id').single();
      if (error) throw error;
      const invoiceId = (data as { id: string }).id;
      if (id) {
        const del = await sb.from('invoice_lines').delete().eq('invoice_id', invoiceId);
        if (del.error) throw del.error;
      }
      if (lines.length > 0) {
        const ins = await sb.from('invoice_lines').insert(lines.map((l, i) => ({ ...l, invoice_id: invoiceId, position: i + 1 })));
        if (ins.error) throw ins.error;
      }
      return invoiceId;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useDeleteDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().from('invoices').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Only drafts can be deleted.');
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export async function invoiceCodeProblems(id: string): Promise<string[]> {
  const { data, error } = await requireSupabase().rpc('invoice_code_problems', { p_invoice_id: id });
  if (error) throw error;
  return (data as string[] | null) ?? [];
}

export function useIssueInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, issueDate }: { id: string; issueDate?: string }) => {
      const { data, error } = await requireSupabase().rpc('issue_invoice', issueDate ? { p_invoice_id: id, p_issue_date: issueDate } : { p_invoice_id: id });
      if (error) throw error;
      return data as { id: string; number: string };
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useVoidInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { error } = await requireSupabase().rpc('void_invoice', { p_invoice_id: id, p_reason: reason });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useRecordPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: Omit<Payment, 'id' | 'created_at'>) => {
      const { error } = await requireSupabase().from('payments').insert(p);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useDeletePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('payments').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useSaveClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<Omit<Claim, 'created_at'>> & { invoice_id: string }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('claims').update(values).eq('id', id) : sb.from('claims').insert(values);
      const { error } = await q;
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

export function useDeleteClaim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('claims').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

/** Claims still waiting on a scheme, with what's been paid, for the Billing screen. */
export function useOpenClaims() {
  return useQuery({
    queryKey: ['invoices', 'open-claims'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('claims').select('id,invoice_id,claimed_cents,status,submitted_on').eq('status', 'submitted');
      if (error) throw error;
      return data as Pick<Claim, 'id' | 'invoice_id' | 'claimed_cents' | 'status' | 'submitted_on'>[];
    },
  });
}

export function useReceivedSince(fromIso: string) {
  return useQuery({
    queryKey: ['invoices', 'received', fromIso],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('payments').select('amount_cents').gte('paid_on', fromIso);
      if (error) throw error;
      return (data as { amount_cents: number }[]).reduce((s, p) => s + Number(p.amount_cents), 0);
    },
  });
}

/** ICD-10 codes from a visit's signed notes (codes only). */
export async function visitBillingCodes(encounterId: string): Promise<string[]> {
  const { data, error } = await requireSupabase().rpc('visit_billing_codes', { p_encounter_id: encounterId });
  if (error) throw error;
  return (data as string[] | null) ?? [];
}

// ---------------------------------------------------------------------------
// Price list and ICD-10 list
// ---------------------------------------------------------------------------

export function useBillingItems() {
  return useQuery({
    queryKey: ['billing-items'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('billing_items').select('*').order('position').order('description');
      if (error) throw error;
      return data as BillingItem[];
    },
  });
}

export function useSaveBillingItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<BillingItem>) => {
      const sb = requireSupabase();
      const q = id ? sb.from('billing_items').update(values).eq('id', id) : sb.from('billing_items').insert(values);
      const { data, error } = await q.select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Only an admin can change the price list.');
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['billing-items'] }),
  });
}

/** Search the imported ICD-10 MIT by code or words. */
export async function searchIcd10(text: string, limit = 10): Promise<Icd10Code[]> {
  const t = text.trim().replace(/[%*,()"\\]/g, '');
  if (!t) return [];
  const sb = requireSupabase();
  const codeLike = t.toUpperCase().replace(/\s/g, '');
  const words = t.split(/\s+/).filter(Boolean);
  let q = sb.from('icd10_codes').select('code,description').eq('valid_clinical', true);
  if (/^[A-Za-z]\d/.test(codeLike)) q = q.ilike('code', `${codeLike.length > 3 && !codeLike.includes('.') ? codeLike.slice(0, 3) + '.' + codeLike.slice(3) : codeLike}%`);
  else for (const w of words) q = q.ilike('description', `%${w}%`);
  const { data, error } = await q.order('code').limit(limit);
  if (error) throw error;
  return (data as { code: string; description: string }[]).map((r) => ({ code: r.code, label: r.description }));
}

export async function lookupIcd10(codes: string[]): Promise<Icd10Code[]> {
  if (codes.length === 0) return [];
  const { data, error } = await requireSupabase().from('icd10_codes').select('code,description').in('code', codes);
  if (error) throw error;
  return (data as { code: string; description: string }[]).map((r) => ({ code: r.code, label: r.description }));
}

/** Uploads the parsed MIT in batches; the first batch replaces the old list. */
export async function importIcd10(rows: MitRow[], source: string, onProgress?: (done: number, total: number) => void): Promise<number> {
  const sb = requireSupabase();
  const parts = batches(rows, 2000);
  let done = 0;
  for (let i = 0; i < parts.length; i++) {
    const { error } = await sb.rpc('import_icd10_codes', { p_rows: parts[i], p_replace: i === 0, p_source: i === parts.length - 1 ? source : null });
    if (error) throw error;
    done += parts[i]!.length;
    onProgress?.(done, rows.length);
  }
  return done;
}

// ---------------------------------------------------------------------------
// Expenses (receipt photos in the private 'receipts' bucket: {yyyy}/{mm}/{expense_id}.jpg)
// ---------------------------------------------------------------------------

export function useExpenses() {
  return useQuery({
    queryKey: ['expenses'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('expenses').select('*').is('deleted_at', null)
        .order('spent_on', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
      if (error) throw error;
      return data as Expense[];
    },
  });
}

export function useExpense(id: string | undefined) {
  return useQuery({
    queryKey: ['expenses', 'one', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('expenses').select('*').eq('id', id!).single();
      if (error) throw error;
      return data as Expense;
    },
  });
}

export type ExpenseInput = Pick<Expense, 'spent_on' | 'amount_cents' | 'vat_cents' | 'category' | 'supplier' | 'description' | 'payment_method'>;

/** Uploads the photo (if any) first, then saves the expense. New expenses get their id on the device. */
export function useSaveExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values, photo, existingPath }: { id?: string; values: ExpenseInput; photo: Blob | null; existingPath?: string | null }) => {
      const sb = requireSupabase();
      const expenseId = id ?? crypto.randomUUID();
      let receipt_path = existingPath ?? null;
      if (photo) {
        receipt_path = receiptPath(expenseId, values.spent_on);
        const up = await sb.storage.from('receipts').upload(receipt_path, photo, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw up.error;
      }
      const row = { ...values, receipt_path };
      const q = id ? sb.from('expenses').update(row).eq('id', id) : sb.from('expenses').insert({ id: expenseId, ...row });
      const { error } = await q;
      if (error) throw error;
      return expenseId;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
}

/** Expenses are never deleted: they're marked as deleted and leave the lists and reports. */
export function useSoftDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('expenses').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
}

export function useReceiptUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['receipt-url', path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await requireSupabase().storage.from('receipts').createSignedUrl(path!, 3600);
      if (error) {
        if (/not found/i.test(error.message)) return null;
        throw error;
      }
      return data.signedUrl;
    },
  });
}

export function useExpensesSince(fromIso: string) {
  return useQuery({
    queryKey: ['expenses', 'since', fromIso],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('expenses').select('amount_cents').is('deleted_at', null).gte('spent_on', fromIso);
      if (error) throw error;
      return (data as { amount_cents: number }[]).reduce((s, e) => s + Number(e.amount_cents), 0);
    },
  });
}

// ---------------------------------------------------------------------------
// Appointments diary
// ---------------------------------------------------------------------------

const APPOINTMENT_SELECT = '*,patients(first_name,last_name,preferred_name,file_no,phone,address)';

/** Bookings starting in [fromIso, toIso), earliest first. */
export function useAppointments(fromIso: string, toIso: string) {
  return useQuery({
    queryKey: ['appointments', fromIso, toIso],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('appointments').select(APPOINTMENT_SELECT)
        .gte('starts_at', fromIso).lt('starts_at', toIso).order('starts_at');
      if (error) throw error;
      return data as Appointment[];
    },
  });
}

export function usePatientAppointments(patientId: string | undefined, fromIso: string) {
  return useQuery({
    queryKey: ['appointments', 'patient', patientId, fromIso],
    enabled: !!patientId,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('appointments').select(APPOINTMENT_SELECT)
        .eq('patient_id', patientId!).gte('starts_at', fromIso).order('starts_at').limit(10);
      if (error) throw error;
      return data as Appointment[];
    },
  });
}

export function useAppointment(id: string | undefined) {
  return useQuery({
    queryKey: ['appointments', 'one', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('appointments').select(APPOINTMENT_SELECT).eq('id', id!).single();
      if (error) throw error;
      return data as Appointment;
    },
  });
}

export type AppointmentInput = Omit<Appointment, 'id' | 'created_at' | 'encounter_id' | 'patients'>;

export function useSaveAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: Partial<AppointmentInput> & { id?: string }) => {
      const sb = requireSupabase();
      const q = id ? sb.from('appointments').update(values).eq('id', id) : sb.from('appointments').insert(values);
      const { data, error } = await q.select('id').single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['appointments'] }),
  });
}

export function useDeleteAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('appointments').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['appointments'] }),
  });
}

/** The patient has arrived: starts their visit and links it to the booking. */
export function useCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().rpc('check_in_appointment', { p_appointment_id: id });
      if (error) throw error;
      return data as Appointment;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: ['encounters'] });
    },
  });
}

/** Are the accounting screens (billing, expenses, reports and tax pack) in use? Off for Omnacare. Hidden until known. */
export function useAccounting(): boolean {
  return useSettings().data?.use_accounting ?? false;
}

// ---------------------------------------------------------------------------
// The patient master: cases (phase 4, migration 0016)
// ---------------------------------------------------------------------------

/** Every case (or one patient's) with sessions, authorisation and checklist, from case_overview(). */
export function useCases(patientId: string | null = null) {
  return useQuery({
    queryKey: ['cases', patientId ?? 'all'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('case_overview', { p_patient_id: patientId });
      if (error) throw error;
      return (data as CaseRow[]).map((r) => ({ ...r, cash_rate_cents: r.cash_rate_cents == null ? null : Number(r.cash_rate_cents), sessions_per_week: r.sessions_per_week == null ? null : Number(r.sessions_per_week) }));
    },
  });
}

/** Creates or updates a case; with auth, also its PMB authorisation (in the same step). Returns the case id. */
export function useSaveCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string; patientId: string; values: CaseInput; auth: CaseAuthInput | null }) => {
      const { data, error } = await requireSupabase().rpc('save_case', { p_id: v.id ?? null, p_patient_id: v.patientId, p: v.values, p_auth: v.auth });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cases'] });
      void qc.invalidateQueries({ queryKey: ['authorisations'] });
    },
  });
}
