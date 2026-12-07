// An in-memory stand-in for the parts of Supabase the app uses (auth with MFA, PostgREST tables, RPCs, storage),
// for clicking through the UI in a headless browser without a real project. It mirrors the database rules
// closely enough for UI testing; the real rules are tested by supabase/tests/db_tests.sql. Never used by the app.

const crypto = require('node:crypto');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function createFakeSupabase({ today, as = 'doctor', accounting = false }) {
  const people = {
    doctor: { id: '00000000-0000-0000-0000-00000000000d', email: 'doctor@example.com', display_name: 'Faatimah Essop', role: 'clinician', is_admin: true, discipline: 'speech_audiology' },
    reception: { id: '00000000-0000-0000-0000-00000000000c', email: 'reception@example.com', display_name: 'Lindiwe Khumalo', role: 'reception', is_admin: false },
  };
  let me = people[as];
  const ts = '2026-11-01T08:00:00Z';
  const now = () => new Date().toISOString();
  const uuid = () => crypto.randomUUID();
  class DbError extends Error { constructor(message, status = 400, code = 'P0001') { super(message); this.status = status; this.code = code; } }

  const db = {
    practice_settings: [{
      id: 1, practice_name: 'Omnacare Multidisciplinary Practice', legal_name: null, practice_no: null, registration_no: null,
      address: 'K90 Centre, Suite N5B, Cnr North Rand & Rondebult Rd, Jansen Park, Boksburg, 1459', phone: '076 034 4131', alt_phone: null,
      email: 'info@omnacare.co.za', bank_name: null, account_name: null, account_no: null, branch_code: null, account_type: null,
      vat_registered: false, vat_no: null, vat_rate_bp: 1500, file_prefix: 'OC-', invoice_prefix: 'INV-', payment_terms_days: 30,
      invoice_footer: 'Bringing rehabilitation home', financial_year_start_month: 3, idle_sign_out_minutes: 15, require_mfa: true, diary_start: '09:00:00', diary_end: '17:00:00', slot_minutes: 60, use_accounting: accounting, last_backup_at: null, updated_at: ts,
    }],
    schemes: ['Affinity Health', 'Bestmed', 'Bonitas', 'Discovery Health', 'Kaelo', 'Sizwe Hosmed'].map((name) => ({ id: uuid(), name, active: true })),
    patients: [],
    medical_aid_memberships: [],
    documents: [],
    access_log: [],
    encounters: [],
    clinical_notes: [],
    patient_clinical: [],
    treatment_plans: [],
    exercises: [],
    referrers: [],
    case_conferences: [],
    funders: [],
    authorisations: [],
    cases: [],
    funder_reports: [],
    case_actions: [],
    report_letters: [],
    home_programmes: [],
    home_programme_items: [],
    outcome_measures: [],
    invoices: [],
    invoice_lines: [],
    payments: [],
    claims: [],
    billing_items: [],
    icd10_codes: [],
    expenses: [],
    appointments: [],
    audit_log: [],
    staff: Object.values(people).map((p) => ({ user_id: p.id, display_name: p.display_name, role: p.role, is_admin: p.is_admin, hpcsa_no: null, active: true, email: p.email, discipline: p.discipline ?? null, job_title: null })),
  };
  const logins = { 'sister@example.com': uuid() }; // a login that exists but isn't staff yet
  let fileCounter = 0;
  const storage = new Map();
  const isClinicalKind = (k) => !['id_document', 'medical_aid_card', 'consent_form', 'other_admin', 'authorisation_letter', 'ma_application'].includes(k);
  const searchText = (p) => [p.first_name, p.last_name, p.preferred_name, p.file_no, p.id_number, p.passport_no,
    ...[p.phone, p.alt_phone].map((v) => (v || '').replace(/\D/g, '').replace(/^27(\d{9})$/, '0$1'))].map((v) => v ?? '').join(' ').toLowerCase();

  const defaults = {
    patients: () => ({ id: uuid(), preferred_name: null, id_number: null, passport_no: null, date_of_birth: null, sex: null, phone: null, alt_phone: null, email: null,
      address: null, language: null, next_of_kin_name: null, next_of_kin_phone: null, next_of_kin_relationship: null, admin_notes: null, referrer_id: null, town: null, payment_type: null, cash_rate_cents: null, archived: false, created_at: now(), updated_at: now() }),
    medical_aid_memberships: () => ({ id: uuid(), plan: null, dependant_code: null, is_main_member: true, main_member_name: null, main_member_id_number: null, main_member_phone: null, valid_from: null, valid_to: null, created_at: now(), updated_at: now() }),
    schemes: () => ({ id: uuid(), active: true }),
    invoices: () => ({ id: uuid(), seq: null, number: null, status: 'draft', encounter_id: null, bill_to: 'patient', membership_id: null, patient_snapshot: null,
      membership_snapshot: null, seller_snapshot: null, issue_date: null, due_date: null, notes: null, vat_rate_bp: 0, subtotal_cents: 0, vat_cents: 0, total_cents: 0,
      void_reason: null, voided_at: null, created_at: now(), updated_at: now() }),
    invoice_lines: () => ({ id: uuid(), position: 0, service_date: null, tariff_code: null, icd10_codes: [], nappi_code: null, quantity: 1 }),
    payments: () => ({ id: uuid(), payer: 'patient', claim_id: null, paid_on: today, method: 'eft', reference: null, notes: null, created_at: now() }),
    claims: () => ({ id: uuid(), submitted_on: today, status: 'submitted', scheme_reference: null, rejection_reason: null, notes: null, created_at: now(), updated_at: now() }),
    appointments: () => ({ id: uuid(), patient_id: null, caller_name: null, caller_phone: null, visit_address: null, duration_minutes: 15, kind: 'home_visit', reason: null, clinician_id: null,
      status: 'booked', source: 'phone', encounter_id: null, notes: null, created_at: now(), updated_at: now() }),
    expenses: () => ({ id: uuid(), vat_cents: 0, supplier: null, description: null, payment_method: 'card', receipt_path: null, deleted_at: null, created_at: now(), updated_at: now() }),
    billing_items: () => ({ id: uuid(), tariff_code: null, nappi_code: null, active: true, position: 0, created_at: now(), updated_at: now() }),
    referrers: () => ({ id: uuid(), profession: null, practice: null, practice_no: null, phone: null, email: null, address: null, active: true, created_at: now(), updated_at: now() }),
    funders: () => ({ id: uuid(), kind: 'medical_aid', contact_person: null, phone: null, email: null, notes: null, active: true, created_at: now(), updated_at: now() }),
    authorisations: () => ({ id: uuid(), reference: null, sessions_used_before: 0, case_manager_name: null, case_manager_email: null, case_manager_phone: null, notes: null, cancelled_at: null, cancel_reason: null, created_at: now(), updated_at: now() }),
    exercises: () => ({ id: uuid(), body_area: 'general', instructions: '', default_sets: null, default_reps: null, default_hold_seconds: null, default_frequency: null, image_path: null, active: true, created_at: now(), updated_at: now() }),
    encounters: () => ({ id: uuid(), seen_at: now(), kind: 'in_person', reason: null, clinician_id: null, created_at: now(), updated_at: now() }),
  };

  function beforeInsert(table, row) {
    if (table === 'patients') {
      if (row.id_number && db.patients.some((p) => p.id_number === row.id_number)) throw new DbError('duplicate key value violates unique constraint "patients_id_number_key"', 409, '23505');
      const typed = (row.file_no ?? '').trim().toUpperCase();
      if (typed) {
        if (db.patients.some((p) => (p.file_no ?? '').toUpperCase() === typed)) throw new DbError(`File number ${typed} is already used by another patient`);
        row.file_no = typed;
      } else {
        do { fileCounter += 1; row.file_no = db.practice_settings[0].file_prefix + String(fileCounter).padStart(5, '0'); }
        while (db.patients.some((p) => p.file_no === row.file_no));
      }
    }
    if (table === 'invoices') {
      if (row.bill_to === 'medical_aid' && !row.membership_id) throw new DbError('new row for relation "invoices" violates check constraint "medical_aid_needs_membership"', 400, '23514');
      row.vat_rate_bp = settings().vat_registered ? settings().vat_rate_bp : 0;
    }
    if (table === 'invoice_lines') {
      if (invOf(row.invoice_id)?.status !== 'draft') throw new DbError('Lines of an issued or void invoice cannot be changed');
      row.amount_cents = Math.round(Number(row.quantity) * row.unit_price_cents);
    }
    if (table === 'payments' && invOf(row.invoice_id)?.status !== 'issued') throw new DbError('Payments can only be recorded against issued invoices');
    if (table === 'claims' && invOf(row.invoice_id)?.status !== 'issued') throw new DbError('Claims can only be made for issued invoices');
    if (table === 'billing_items' && !me.is_admin) throw new DbError('new row violates row-level security policy for table "billing_items"', 403, '42501');
    if (table === 'appointments' && !row.patient_id && !row.caller_name) throw new DbError('new row for relation "appointments" violates check constraint "who_is_coming"', 400, '23514');
    if (table === 'schemes' && db.schemes.some((s) => s.name === row.name)) throw new DbError('duplicate key value violates unique constraint "schemes_name_key"', 409, '23505');
  }
  function afterWrite(table, row) {
    if (table === 'patients') row.search_text = searchText(row);
  }

  // ---- query parsing ----
  function parseFilters(params) {
    const filters = [];
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns'].includes(k)) continue;
      const dot = v.indexOf('.');
      const op = v.slice(0, dot); const val = v.slice(dot + 1);
      filters.push((row) => {
        const x = row[k];
        switch (op) {
          case 'eq': return String(x) === val;
          case 'is': return val === 'null' ? x == null : String(x) === val;
          case 'gte': return String(x) >= val;
          case 'lte': return String(x) <= val;
          case 'neq': return String(x) !== val;
          case 'in': return val.replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, '')).includes(String(x));
          case 'lt': return String(x) < val;
          case 'ilike': {
            const re = new RegExp('^' + val.split('%').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
            return re.test(String(x ?? ''));
          }
          default: throw new DbError(`fake: unsupported operator ${op}`);
        }
      });
    }
    return filters;
  }
  function applyOrder(rows, order) {
    if (!order) return rows;
    const keys = order.split(',').map((o) => { const [col, ...mods] = o.split('.'); return { col, desc: mods.includes('desc'), nullsFirst: mods.includes('nullsfirst') }; });
    return [...rows].sort((a, b) => {
      for (const { col, desc, nullsFirst } of keys) {
        const x = a[col], y = b[col];
        if (x == null && y == null) continue;
        if (x == null) return nullsFirst ? -1 : 1;
        if (y == null) return nullsFirst ? 1 : -1;
        if (x < y) return desc ? 1 : -1;
        if (x > y) return desc ? -1 : 1;
      }
      return 0;
    });
  }
  const pick = (row, select) => {
    if (!select) return { ...row };
    const embed = /patients\(([^)]*)\)/.exec(select);
    const children = [...select.matchAll(/(invoice_lines|payments|claims)\(\*\)/g)].map((m) => m[1]);
    const cols = select.replace(/,?\w+\([^)]*\)/g, '').split(',').filter(Boolean);
    const out = cols.includes('*') ? { ...row } : {};
    if (!cols.includes('*')) for (const c of cols) out[c] = row[c];
    for (const c of children) out[c] = db[c].filter((x) => x.invoice_id === row.id).map((x) => ({ ...x }));
    if (embed) {
      const p = db.patients.find((x) => x.id === row.patient_id);
      out.patients = p ? Object.fromEntries(embed[1].split(',').map((c) => [c, p[c]])) : null;
    }
    return out;
  };

  const covers = (a, s2) => a === s2 || (s2 === 'speech_audiology' && ['speech_therapy', 'audiology'].includes(a)) || (a === 'speech_audiology' && ['speech_therapy', 'audiology'].includes(s2));
  const jhbDay = (iso) => new Date(new Date(iso).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
  const authUsage = (patientId) => db.authorisations.filter((a) => !patientId || a.patient_id === patientId).map((a) => {
    const p = db.patients.find((x) => x.id === a.patient_id);
    const f = db.funders.find((x) => x.id === a.funder_id);
    const used = (a.sessions_used_before ?? 0) + db.encounters.filter((e) => e.patient_id === a.patient_id && jhbDay(e.seen_at) >= a.valid_from && jhbDay(e.seen_at) <= a.valid_to
      && covers(a.discipline, db.staff.find((s2) => s2.user_id === e.clinician_id)?.discipline)).length;
    const plus7 = new Date(new Date(today + 'T00:00:00Z').getTime() + 7 * 86400000).toISOString().slice(0, 10);
    const status = a.cancelled_at ? 'cancelled' : a.valid_from > today ? 'not_started' : a.valid_to < today ? 'expired' : used >= a.sessions_authorised ? 'used_up'
      : a.sessions_authorised - used <= 2 ? 'running_low' : a.valid_to <= plus7 ? 'expiring' : 'active';
    return { ...a, patient_name: `${p.first_name} ${p.last_name}`, file_no: p.file_no, funder_name: f.name, sessions_used: used, sessions_left: a.sessions_authorised - used, status };
  }).sort((x, y) => (x.valid_to < y.valid_to ? 1 : -1));
  const clinicianOnly = () => { if (me.role !== 'clinician') throw new DbError('Not allowed: clinical information is for clinicians only'); };
  const authorName = (id) => db.staff.find((s) => s.user_id === id)?.display_name ?? null;
  let logId = 0;
  const log = (patient_id, action, detail = null) => db.access_log.push({ id: ++logId, at: now(), actor: me.id, patient_id, action, detail });

  // ---- billing rules (mirroring the migrations) ----
  let invoiceCounter = 0;
  const settings = () => db.practice_settings[0];
  const invOf = (id) => db.invoices.find((i) => i.id === id);
  const roundHalfUp = (n) => Math.floor(n + 0.5);
  const recalc = (invoiceId) => {
    const inv = invOf(invoiceId);
    if (!inv || inv.status !== 'draft') return;
    const sub = db.invoice_lines.filter((l) => l.invoice_id === invoiceId).reduce((t, l) => t + l.amount_cents, 0);
    const vat = roundHalfUp((sub * inv.vat_rate_bp) / 10000);
    Object.assign(inv, { subtotal_cents: sub, vat_cents: vat, total_cents: sub + vat });
  };
  const codeProblems = (inv) => {
    if (inv.bill_to !== 'medical_aid') return [];
    const out = [];
    const mit = db.icd10_codes.length > 0;
    for (const l of db.invoice_lines.filter((x) => x.invoice_id === inv.id).sort((a, b) => a.position - b.position)) {
      if (l.icd10_codes.length === 0) { out.push(`“${l.description}” has no ICD-10 code`); continue; }
      if (!mit) continue;
      l.icd10_codes.forEach((c, i) => {
        const row = db.icd10_codes.find((x) => x.code === c);
        if (!row) out.push(`${c} on “${l.description}” isn't in the ICD-10 list`);
        else if (!row.valid_clinical) out.push(`${c} on “${l.description}” isn't valid for claims: use a more specific code`);
        else if (i === 0 && !row.valid_primary) out.push(`${c} on “${l.description}” can't be the first code: put the main diagnosis first`);
      });
    }
    return out;
  };
  const views = {
    invoice_balances: () => db.invoices.map((i) => {
      const p = db.patients.find((x) => x.id === i.patient_id);
      const pays = db.payments.filter((x) => x.invoice_id === i.id);
      const paid = pays.reduce((t, x) => t + x.amount_cents, 0);
      const snap = i.patient_snapshot ?? p;
      return {
        id: i.id, number: i.number, status: i.status, patient_id: i.patient_id, patient_name: `${snap.first_name} ${snap.last_name}`, file_no: p?.file_no ?? null,
        bill_to: i.bill_to, issue_date: i.issue_date, due_date: i.due_date, subtotal_cents: i.subtotal_cents, vat_cents: i.vat_cents, total_cents: i.total_cents,
        paid_cents: paid, scheme_paid_cents: pays.filter((x) => x.payer === 'medical_aid').reduce((t, x) => t + x.amount_cents, 0),
        balance_cents: i.total_cents - paid, is_overdue: i.status === 'issued' && i.total_cents - paid > 0 && i.due_date < today,
      };
    }),
  };

  const rpc = {
    issue_invoice: ({ p_invoice_id, p_issue_date }) => {
      const inv = invOf(p_invoice_id);
      if (!inv) throw new DbError('Invoice not found');
      if (inv.status !== 'draft') throw new DbError('Only drafts can be issued');
      if (!db.invoice_lines.some((l) => l.invoice_id === inv.id)) throw new DbError('Add at least one line before issuing');
      const s = settings();
      if (inv.bill_to === 'medical_aid') {
        if (!s.practice_no) throw new DbError('Add the practice number (BHF/PCNS) in Settings before billing a medical aid');
        const probs = codeProblems(inv);
        if (probs.length) throw new DbError(`Check the ICD-10 codes: ${probs.join('; ')}`);
      }
      inv.vat_rate_bp = s.vat_registered ? s.vat_rate_bp : 0;
      recalc(inv.id);
      invoiceCounter += 1;
      const date = p_issue_date ?? today;
      const due = new Date(date + 'T00:00:00Z'); due.setUTCDate(due.getUTCDate() + s.payment_terms_days);
      const m = db.medical_aid_memberships.find((x) => x.id === inv.membership_id);
      Object.assign(inv, {
        status: 'issued', seq: invoiceCounter, number: s.invoice_prefix + String(invoiceCounter).padStart(4, '0'), issue_date: date, due_date: due.toISOString().slice(0, 10),
        patient_snapshot: { ...db.patients.find((p) => p.id === inv.patient_id) }, seller_snapshot: { ...s },
        membership_snapshot: m ? { ...m, scheme_name: db.schemes.find((x) => x.id === m.scheme_id)?.name } : null, updated_at: now(),
      });
      return { ...inv };
    },
    void_invoice: ({ p_invoice_id, p_reason }) => {
      if (!p_reason || !p_reason.trim()) throw new DbError('A reason is required to void an invoice');
      if (db.payments.some((p) => p.invoice_id === p_invoice_id)) throw new DbError('This invoice has payments recorded. Remove them before voiding.');
      if (db.claims.some((c) => c.invoice_id === p_invoice_id)) throw new DbError('This invoice has a medical aid claim. Remove the claim before voiding.');
      const inv = db.invoices.find((i) => i.id === p_invoice_id && i.status === 'issued');
      if (!inv) throw new DbError('Only issued invoices can be voided');
      Object.assign(inv, { status: 'void', void_reason: p_reason.trim(), voided_at: now() });
      return { ...inv };
    },
    backup_restricted_data: () => {
      if (!me.is_admin) throw new DbError('Not allowed: only an admin can make a backup');
      const clin = me.role === 'clinician';
      if (clin) log(null, 'export_clinical', 'Backup with clinical records');
      return {
        includes_clinical: clin,
        documents: db.documents.filter((d) => clin || !isClinicalKind(d.kind)),
        patient_clinical: clin ? db.patient_clinical : null,
        clinical_notes: clin ? db.clinical_notes.filter((n) => n.signed_at) : null,
        treatment_plans: clin ? db.treatment_plans : null,
        outcome_measures: clin ? db.outcome_measures : null,
        home_programmes: clin ? db.home_programmes : null,
        home_programme_items: clin ? db.home_programme_items : null,
        report_letters: clin ? db.report_letters : null,
        funder_reports: clin ? db.funder_reports : null,
        case_conferences: clin ? db.case_conferences.filter((c) => c.finalised_at) : null,
        case_actions: clin ? db.case_actions.filter((a) => db.case_conferences.find((c) => c.id === a.conference_id)?.finalised_at) : null,
      };
    },
    check_in_appointment: ({ p_appointment_id }) => {
      const a = db.appointments.find((x) => x.id === p_appointment_id);
      if (!a) throw new DbError('Appointment not found');
      if (!a.patient_id) throw new DbError(`Register ${a.caller_name ?? 'the caller'} as a patient first, then mark them as arrived`);
      if (a.status !== 'booked') throw new DbError(`This appointment is already marked as ${a.status.replace('_', '-')}`);
      const e = { id: uuid(), patient_id: a.patient_id, seen_at: now(), kind: a.kind, reason: a.reason, clinician_id: a.clinician_id, created_at: now(), updated_at: now() };
      db.encounters.push(e);
      Object.assign(a, { status: 'arrived', encounter_id: e.id, updated_at: now() });
      return { ...a };
    },
    record_backup: () => {
      if (!me.is_admin) throw new DbError('Not allowed: only an admin can make a backup');
      settings().last_backup_at = now();
      return settings().last_backup_at;
    },
    invoice_code_problems: ({ p_invoice_id }) => codeProblems(invOf(p_invoice_id)),
    visit_billing_codes: ({ p_encounter_id }) => [...new Set(db.clinical_notes.filter((n) => n.encounter_id === p_encounter_id && n.signed_at).flatMap((n) => n.icd10_codes))].sort(),
    import_icd10_codes: ({ p_rows, p_replace, p_source }) => {
      if (!me.is_admin) throw new DbError('Not allowed: only an admin can import the ICD-10 list');
      if (p_replace) db.icd10_codes = [];
      let n = 0;
      for (const r of p_rows) {
        if (!r.code || !r.description) continue;
        db.icd10_codes = db.icd10_codes.filter((x) => x.code !== r.code).concat({ code: r.code, description: r.description, valid_clinical: r.valid_clinical !== false, valid_primary: r.valid_primary !== false, gender: r.gender ?? null });
        n++;
      }
      if (p_source) Object.assign(settings(), { icd10_source: p_source, icd10_imported_at: now() });
      return n;
    },
    patient_clinical_record: ({ p_patient_id }) => {
      clinicianOnly();
      log(p_patient_id, 'view_clinical_record');
      const notes = db.clinical_notes
        .filter((n) => n.patient_id === p_patient_id && (n.signed_at || n.author === me.id))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .map((n) => ({ ...n, author_name: authorName(n.author), author_discipline: db.staff.find((x) => x.user_id === n.author)?.discipline ?? null }));
      const day = (iso) => new Date(new Date(iso).getTime() + 2 * 3600_000).toISOString().slice(0, 10); // Johannesburg date
      const plans = db.treatment_plans
        .filter((tp) => tp.patient_id === p_patient_id)
        .map((tp) => ({ ...tp, author_name: authorName(tp.created_by), sessions_done: db.encounters.filter((e) => e.patient_id === p_patient_id && day(e.seen_at) >= tp.started_on && (!tp.ended_on || day(e.seen_at) <= tp.ended_on)).length }))
        .sort((a, b) => (a.status === 'active') !== (b.status === 'active') ? (a.status === 'active' ? -1 : 1) : (a.started_on < b.started_on ? 1 : -1));
      const measures = db.outcome_measures.filter((m) => m.patient_id === p_patient_id)
        .sort((a, b) => (a.measured_on + a.created_at < b.measured_on + b.created_at ? -1 : 1));
      const programmes = db.home_programmes.filter((hp) => hp.patient_id === p_patient_id)
        .sort((a, b) => (a.status === 'active') !== (b.status === 'active') ? (a.status === 'active' ? -1 : 1) : (a.created_at < b.created_at ? 1 : -1))
        .map((hp) => ({ ...hp, items: db.home_programme_items.filter((i) => i.programme_id === hp.id).sort((a, b) => a.position - b.position) }));
      const letters = db.report_letters.filter((l) => l.patient_id === p_patient_id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      const conferences = db.case_conferences.filter((c) => c.patient_id === p_patient_id && (c.finalised_at || c.author === me.id))
        .sort((a, b) => (a.held_on + a.created_at < b.held_on + b.created_at ? 1 : -1))
        .map((c) => ({ ...c, author_name: authorName(c.author), attendee_names: db.staff.filter((x) => c.attendees.includes(x.user_id)).map((x) => x.display_name).sort(),
          actions: db.case_actions.filter((a) => a.conference_id === c.id).sort((a, b) => a.position - b.position).map((a) => ({ ...a, assigned_name: authorName(a.assigned_to) })) }));
      const funder_reports = db.funder_reports.filter((x) => x.patient_id === p_patient_id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      return { summary: db.patient_clinical.find((c) => c.patient_id === p_patient_id) ?? null, notes, plans, measures, programmes, letters, conferences, funder_reports };
    },
    save_plan: ({ p_id, p_patient_id, p_condition, p_icd10_codes, p_goals, p_planned_sessions, p_started_on, p_referrer_id, p_discipline }) => {
      clinicianOnly();
      if (!p_condition || !p_condition.trim()) throw new DbError('Say what condition is being treated');
      const fields = { condition: p_condition.trim(), icd10_codes: p_icd10_codes ?? [], goals: p_goals && p_goals.trim() ? p_goals.trim() : null, planned_sessions: p_planned_sessions ?? null };
      if (p_id) {
        const tp = db.treatment_plans.find((x) => x.id === p_id && x.patient_id === p_patient_id);
        if (!tp) throw new DbError('Treatment plan not found');
        if (tp.status !== 'active') throw new DbError('This plan has ended. Reopen it before changing it.');
        Object.assign(tp, fields, { started_on: p_started_on ?? tp.started_on, referrer_id: p_referrer_id ?? null, discipline: p_discipline ?? tp.discipline ?? null, updated_at: now() });
        return { ...tp };
      }
      const tp = { id: uuid(), patient_id: p_patient_id, ...fields, discipline: p_discipline ?? db.staff.find((x) => x.user_id === me.id)?.discipline ?? null, referrer_id: p_referrer_id ?? db.patients.find((x) => x.id === p_patient_id)?.referrer_id ?? null, started_on: p_started_on ?? today, status: 'active', ended_on: null, outcome_summary: null, created_by: me.id, created_at: now(), updated_at: now() };
      db.treatment_plans.push(tp);
      return { ...tp };
    },
    set_plan_status: ({ p_id, p_status, p_outcome_summary, p_ended_on }) => {
      clinicianOnly();
      const tp = db.treatment_plans.find((x) => x.id === p_id);
      if (!tp) throw new DbError('Treatment plan not found');
      if (p_status === 'active') Object.assign(tp, { status: 'active', ended_on: null });
      else {
        const end = p_ended_on ?? today;
        if (end < tp.started_on) throw new DbError('A plan cannot end before it started');
        Object.assign(tp, { status: p_status, ended_on: end, outcome_summary: p_outcome_summary && p_outcome_summary.trim() ? p_outcome_summary.trim() : tp.outcome_summary });
      }
      tp.updated_at = now();
      return { ...tp };
    },
    add_measures: ({ p_patient_id, p_plan_id, p_measured_on, p_measures }) => {
      clinicianOnly();
      if (p_measured_on > today) throw new DbError('Scores cannot be dated in the future');
      if (!Array.isArray(p_measures) || p_measures.length === 0) throw new DbError('Enter at least one score');
      for (const m of p_measures) {
        if (m.kind === 'pain' && !(m.value >= 0 && m.value <= 10)) throw new DbError('new row violates check constraint "pain_is_0_to_10"');
        if (m.kind === 'rom' && !(m.value >= -30 && m.value <= 360)) throw new DbError('new row violates check constraint "rom_in_degrees"');
        if (m.scale_max != null && !(m.value >= 0 && m.value <= m.scale_max)) throw new DbError('new row violates check constraint "score_within_scale"');
      }
      for (const m of p_measures) {
        db.outcome_measures.push({ id: uuid(), patient_id: p_patient_id, plan_id: p_plan_id ?? null, measured_on: p_measured_on ?? today, kind: m.kind, label: m.label.trim(),
          side: m.side || null, value: m.value, scale_max: m.scale_max ?? null, unit: m.unit ?? null, notes: null, recorded_by: me.id, created_at: now() });
      }
      return p_measures.length;
    },
    save_programme: ({ p_id, p_patient_id, p_plan_id, p_title, p_notes, p_items }) => {
      clinicianOnly();
      if (!p_title || !p_title.trim()) throw new DbError('Give the programme a title');
      if (!Array.isArray(p_items) || p_items.length === 0) throw new DbError('Add at least one exercise');
      let hp;
      if (p_id) {
        hp = db.home_programmes.find((x) => x.id === p_id && x.patient_id === p_patient_id);
        if (!hp) throw new DbError('Programme not found');
        if (hp.status !== 'active') throw new DbError('This programme was stopped. Start a new one instead.');
        Object.assign(hp, { plan_id: p_plan_id ?? null, title: p_title.trim(), notes: p_notes && p_notes.trim() ? p_notes.trim() : null, updated_at: now() });
        db.home_programme_items = db.home_programme_items.filter((i) => i.programme_id !== p_id);
      } else {
        hp = { id: uuid(), patient_id: p_patient_id, plan_id: p_plan_id ?? null, title: p_title.trim(), notes: p_notes && p_notes.trim() ? p_notes.trim() : null,
          status: 'active', last_shared_at: null, created_by: me.id, created_at: now(), updated_at: now() };
        db.home_programmes.push(hp);
      }
      p_items.forEach((it, i) => db.home_programme_items.push({ id: uuid(), programme_id: hp.id, position: i, exercise_id: it.exercise_id ?? null, name: it.name.trim(),
        instructions: it.instructions ?? '', image_path: it.image_path ?? null, sets: it.sets ?? null, reps: it.reps ?? null, hold_seconds: it.hold_seconds ?? null,
        frequency: it.frequency || null, notes: it.notes || null }));
      return { ...hp };
    },
    set_programme_status: ({ p_id, p_status }) => {
      clinicianOnly();
      const hp = db.home_programmes.find((x) => x.id === p_id);
      if (!hp) throw new DbError('Programme not found');
      hp.status = p_status;
      return { ...hp };
    },
    record_programme_shared: ({ p_id }) => {
      clinicianOnly();
      const hp = db.home_programmes.find((x) => x.id === p_id);
      if (!hp) throw new DbError('Programme not found');
      hp.last_shared_at = now();
      log(hp.patient_id, 'share_programme', hp.title);
      return hp.last_shared_at;
    },
    create_report_letter: ({ p_patient_id, p_plan_id, p_kind, p_referrer_id, p_letter_date, p_text, p_include_scores }) => {
      clinicianOnly();
      const text = Object.fromEntries(Object.entries(p_text ?? {}).filter(([k, v]) => ['to_note', 'findings', 'treatment', 'progress', 'recommendations'].includes(k) && String(v).trim()).map(([k, v]) => [k, String(v).trim()]));
      if (!Object.keys(text).length && !p_plan_id) throw new DbError('Write something in the letter, or link it to a treatment plan');
      const p = db.patients.find((x) => x.id === p_patient_id);
      const tp = p_plan_id ? db.treatment_plans.find((x) => x.id === p_plan_id && x.patient_id === p_patient_id) : null;
      if (p_plan_id && !tp) throw new DbError('That treatment plan belongs to a different patient');
      const day = (iso) => new Date(new Date(iso).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
      const visits = tp ? db.encounters.filter((e) => e.patient_id === p_patient_id && day(e.seen_at) >= tp.started_on && (!tp.ended_on || day(e.seen_at) <= tp.ended_on)).map((e) => day(e.seen_at)).sort() : [];
      const groups = new Map();
      if (tp && p_include_scores !== false) for (const m of db.outcome_measures.filter((x) => x.plan_id === tp.id).sort((a, b) => (a.measured_on + a.created_at < b.measured_on + b.created_at ? -1 : 1))) {
        const k = `${m.kind}|${m.label.toLowerCase()}|${m.side ?? ''}`;
        const g = groups.get(k) ?? { kind: m.kind, label: m.label, side: m.side, unit: m.unit, first_value: m.value, first_on: m.measured_on, count: 0 };
        Object.assign(g, { last_value: m.value, last_on: m.measured_on, count: g.count + 1 });
        groups.set(k, g);
      }
      const st = settings();
      const ref = db.referrers.find((x) => x.id === p_referrer_id);
      const snapshot = {
        practice: { practice_name: st.practice_name, practice_no: st.practice_no, address: st.address, phone: st.phone, email: st.email },
        author: (({ display_name, hpcsa_no, discipline, job_title }) => ({ name: display_name, hpcsa_no, discipline, job_title }))(db.staff.find((x) => x.user_id === me.id)),
        patient: { first_name: p.first_name, last_name: p.last_name, file_no: p.file_no, date_of_birth: p.date_of_birth, id_number: p.id_number },
        referrer: ref ? (({ active, created_at, updated_at, ...rest }) => rest)(ref) : null,
        plan: tp ? { condition: tp.condition, discipline: tp.discipline ?? null, icd10_codes: tp.icd10_codes, goals: tp.goals, planned_sessions: tp.planned_sessions, started_on: tp.started_on, status: tp.status,
          ended_on: tp.ended_on, outcome_summary: tp.outcome_summary, sessions_done: visits.length, first_visit: visits[0] ?? null, last_visit: visits[visits.length - 1] ?? null } : null,
        scores: [...groups.values()],
        text,
      };
      const l = { id: uuid(), patient_id: p_patient_id, plan_id: p_plan_id ?? null, referrer_id: p_referrer_id ?? null, kind: p_kind, letter_date: p_letter_date ?? today, snapshot, author: me.id, created_at: now(), last_sent_at: null };
      db.report_letters.push(l);
      log(p_patient_id, 'create_report', `${p_kind} report`);
      return { ...l };
    },
    record_letter_sent: ({ p_id }) => {
      clinicianOnly();
      const l = db.report_letters.find((x) => x.id === p_id);
      if (!l) throw new DbError('Letter not found');
      l.last_sent_at = now();
      log(l.patient_id, 'send_report', `${l.kind} report`);
      return l.last_sent_at;
    },
    save_conference: ({ p_id, p_patient_id, p_held_on, p_attendees, p_others, p_discussion, p_decisions, p_actions }) => {
      clinicianOnly();
      if ((p_held_on ?? today) > today) throw new DbError('A case conference cannot be dated in the future');
      let c;
      const fields = { held_on: p_held_on ?? today, attendees: p_attendees ?? [], others: p_others && p_others.trim() ? p_others.trim() : null, discussion: p_discussion ?? '', decisions: p_decisions && p_decisions.trim() ? p_decisions.trim() : null };
      if (p_id) {
        c = db.case_conferences.find((x) => x.id === p_id);
        if (!c || c.author !== me.id || c.patient_id !== p_patient_id) throw new DbError('Only the person who started a case conference can edit it');
        if (c.finalised_at) throw new DbError('A finalised case conference cannot be changed or deleted. Record a new one.');
        Object.assign(c, fields, { updated_at: now() });
        db.case_actions = db.case_actions.filter((a) => a.conference_id !== p_id);
      } else {
        c = { id: uuid(), patient_id: p_patient_id, ...fields, author: me.id, created_at: now(), updated_at: now(), finalised_at: null };
        db.case_conferences.push(c);
      }
      (p_actions ?? []).filter((x) => (x.description ?? '').trim()).forEach((x, i) => db.case_actions.push({ id: uuid(), conference_id: c.id, patient_id: p_patient_id, position: i,
        description: x.description.trim(), discipline: x.discipline || null, assigned_to: x.assigned_to || null, due_on: x.due_on || null, done_at: null, done_by: null }));
      return { ...c };
    },
    finalise_conference: ({ p_id }) => {
      clinicianOnly();
      const c = db.case_conferences.find((x) => x.id === p_id);
      if (!c || c.author !== me.id) throw new DbError('Only the person who started a case conference can finalise it');
      if (c.finalised_at) throw new DbError('A finalised case conference cannot be changed or deleted. Record a new one.');
      if (!c.discussion.trim()) throw new DbError('Write what was discussed before finalising');
      c.finalised_at = now();
      return { ...c };
    },
    delete_draft_conference: ({ p_id }) => {
      clinicianOnly();
      const c = db.case_conferences.find((x) => x.id === p_id);
      if (!c || c.author !== me.id) throw new DbError('Only the person who started a case conference can delete the draft');
      if (c.finalised_at) throw new DbError('A finalised case conference cannot be changed or deleted. Record a new one.');
      db.case_conferences = db.case_conferences.filter((x) => x !== c);
      db.case_actions = db.case_actions.filter((a) => a.conference_id !== p_id);
      return null;
    },
    set_action_done: ({ p_id, p_done }) => {
      clinicianOnly();
      const a = db.case_actions.find((x) => x.id === p_id);
      if (!a || !db.case_conferences.find((c) => c.id === a.conference_id)?.finalised_at) throw new DbError("Action not found, or its case conference isn't finalised yet");
      Object.assign(a, p_done ? { done_at: now(), done_by: me.id } : { done_at: null, done_by: null });
      return { ...a };
    },
    my_open_actions: () => {
      clinicianOnly();
      const rows = db.case_actions.filter((a) => a.assigned_to === me.id && !a.done_at && db.case_conferences.find((c) => c.id === a.conference_id)?.finalised_at)
        .map((a) => { const c = db.case_conferences.find((x) => x.id === a.conference_id); const p = db.patients.find((x) => x.id === a.patient_id);
          return { id: a.id, patient_id: a.patient_id, patient_name: `${p.first_name} ${p.last_name}`, file_no: p.file_no, description: a.description, discipline: a.discipline, due_on: a.due_on, held_on: c.held_on }; })
        .sort((x, y) => (x.due_on ?? '9999').localeCompare(y.due_on ?? '9999'));
      if (rows.length) log(null, 'view_actions', 'My open actions');
      return rows;
    },
    authorisation_usage: ({ p_patient_id }) => authUsage(p_patient_id),
    save_case: ({ p_id, p_patient_id, p, p_auth }) => {
      if (!p.discipline) throw new DbError('Choose the discipline');
      if (p.therapist_id && db.staff.find((x) => x.user_id === p.therapist_id)?.role !== 'clinician') throw new DbError('The therapist must be a clinician on the staff list');
      let c = p_id ? db.cases.find((x) => x.id === p_id) : null;
      if (p_id && !c) throw new DbError('Case not found');
      const active = p.active ?? true;
      if (active && db.cases.some((x) => x.id !== p_id && x.patient_id === p_patient_id && x.discipline === p.discipline && x.active)) {
        throw new DbError(`This patient already has an active ${p.discipline.replace(/_/g, ' ')} case. Open that one, or set it inactive first.`);
      }
      let authId = c?.authorisation_id ?? null;
      if (p_auth) {
        if (!p_auth.funder_id) throw new DbError('Choose the medical aid or funder for the authorisation');
        const fields = { funder_id: p_auth.funder_id, reference: p_auth.reference || null, discipline: p.discipline, sessions_authorised: p_auth.sessions_authorised,
          sessions_used_before: p_auth.sessions_used_before ?? 0, valid_from: p_auth.valid_from, valid_to: p_auth.valid_to };
        const a = authId ? db.authorisations.find((x) => x.id === authId) : null;
        if (a) Object.assign(a, fields, { updated_at: now() });
        else { authId = uuid(); db.authorisations.push({ id: authId, patient_id: p_patient_id, case_manager_name: null, case_manager_email: null, case_manager_phone: null, notes: null, cancelled_at: null, cancel_reason: null, created_at: now(), updated_at: now(), ...fields }); }
      }
      const row = { patient_id: p_patient_id, discipline: p.discipline, therapist_id: p.therapist_id || null, start_date: p.start_date || today, active,
        session_minutes: p.session_minutes ?? null, sessions_per_week: p.sessions_per_week ?? null, diagnosis: p.diagnosis || null, icd10_codes: p.icd10_codes ?? [],
        authorisation_id: authId, sessions_allocated: p.sessions_allocated ?? null, sessions_previous: p.sessions_previous ?? 0,
        consent_on: p.consent_on || null, sos_on: p.sos_on || null, fa_on: p.fa_on || null, amtp_draft_on: p.amtp_draft_on || null, ma_app_on: p.ma_app_on || null,
        amtp_final_on: p.amtp_final_on || null, pmb_submitted_on: p.pmb_submitted_on || null, auth_received_on: p.auth_received_on || null,
        commission: !!p.commission, assessment_invoice: p.assessment_invoice || 'pending', action_note: p.action_note || null, updated_at: now() };
      if (c) Object.assign(c, row);
      else { c = { id: uuid(), created_at: now(), ...row }; db.cases.push(c); }
      return c.id;
    },
    case_overview: ({ p_patient_id }) => db.cases.filter((c) => !p_patient_id || c.patient_id === p_patient_id).map((c) => {
      const p = db.patients.find((x) => x.id === c.patient_id);
      const a = db.authorisations.find((x) => x.id === c.authorisation_id);
      const f = a ? db.funders.find((x) => x.id === a.funder_id) : null;
      const m = db.medical_aid_memberships.filter((x) => x.patient_id === p.id && (!x.valid_to || x.valid_to >= today))[0];
      const usage = a ? authUsage(p.id).find((u) => u.id === a.id) : null;
      const current = db.encounters.filter((e) => e.patient_id === c.patient_id && covers(c.discipline, db.staff.find((s2) => s2.user_id === e.clinician_id)?.discipline)
        && jhbDay(e.seen_at) >= (a?.valid_from ?? c.start_date) && (!a || jhbDay(e.seen_at) <= a.valid_to)).length;
      const allocated = a ? a.sessions_authorised : (c.sessions_allocated ?? 0);
      const previous = a ? (a.sessions_used_before ?? 0) : c.sessions_previous;
      const steps = ['consent_on', 'sos_on', 'fa_on', 'amtp_draft_on', 'ma_app_on', 'amtp_final_on', 'pmb_submitted_on', 'auth_received_on'].filter((k) => c[k]).length;
      return { ...c, file_no: p.file_no, first_name: p.first_name, last_name: p.last_name, sex: p.sex, date_of_birth: p.date_of_birth, id_number: p.id_number, address: p.address,
        town: p.town ?? null, phone: p.phone, email: p.email, payment_type: p.payment_type ?? null, cash_rate_cents: p.cash_rate_cents ?? null, patient_archived: p.archived,
        referrer_name: db.referrers.find((r) => r.id === p.referrer_id)?.name ?? null, scheme_name: m ? db.schemes.find((x) => x.id === m.scheme_id)?.name ?? null : null,
        plan: m?.plan ?? null, member_no: m?.member_no ?? null, dependant_code: m?.dependant_code ?? null, therapist_name: db.staff.find((x) => x.user_id === c.therapist_id)?.display_name ?? null,
        funder_id: a?.funder_id ?? null, funder_name: f?.name ?? null, auth_reference: a?.reference ?? null, auth_from: a?.valid_from ?? null, auth_to: a?.valid_to ?? null, auth_status: usage?.status ?? null,
        sessions_allocated: allocated, sessions_previous: previous, sessions_current: current, sessions_total: previous + current, sessions_balance: allocated - previous - current,
        steps_done: steps, pct_complete: Math.floor((steps * 100) / 8) };
    }).sort((x, y) => x.last_name.localeCompare(y.last_name) || Number(y.active) - Number(x.active)),
    create_funder_report: ({ p_patient_id, p_funder_id, p_period_from, p_period_to, p_text }) => {
      clinicianOnly();
      if (!p_period_from || !p_period_to || p_period_to < p_period_from) throw new DbError('Choose the period the report covers');
      if (p_period_to > today) throw new DbError('A report cannot cover days still to come');
      const p = db.patients.find((x) => x.id === p_patient_id);
      const f = db.funders.find((x) => x.id === p_funder_id);
      if (!f) throw new DbError('Funder not found');
      const st = settings();
      const me2 = db.staff.find((x) => x.user_id === me.id);
      const txt = p_text ?? {};
      const disciplines = Object.fromEntries(Object.entries(txt.disciplines ?? {}).filter(([, v]) => (v.progress ?? '').trim() || v.request_sessions)
        .map(([k, v]) => [k, { progress: (v.progress ?? '').trim() || null, request_sessions: v.request_sessions || null }]));
      const snapshot = {
        practice: { practice_name: st.practice_name, practice_no: st.practice_no, address: st.address, phone: st.phone, email: st.email },
        author: { name: me2.display_name, hpcsa_no: me2.hpcsa_no, discipline: me2.discipline ?? null, job_title: me2.job_title ?? null },
        patient: { first_name: p.first_name, last_name: p.last_name, file_no: p.file_no, date_of_birth: p.date_of_birth, id_number: p.id_number },
        membership: null,
        funder: { name: f.name, kind: f.kind, contact_person: f.contact_person, phone: f.phone, email: f.email },
        authorisations: authUsage(p_patient_id).filter((a) => a.funder_id === p_funder_id && a.status !== 'cancelled' && a.valid_from <= p_period_to && a.valid_to >= p_period_from)
          .map((a) => ({ reference: a.reference, discipline: a.discipline, sessions_authorised: a.sessions_authorised, sessions_used: a.sessions_used, valid_from: a.valid_from, valid_to: a.valid_to, case_manager_name: a.case_manager_name, case_manager_email: a.case_manager_email })),
        plans: db.treatment_plans.filter((tp) => tp.patient_id === p_patient_id && tp.started_on <= p_period_to && (!tp.ended_on || tp.ended_on >= p_period_from)).map((tp) => {
          const groups = new Map();
          for (const m of db.outcome_measures.filter((x) => x.plan_id === tp.id).sort((a, b) => (a.measured_on + a.created_at < b.measured_on + b.created_at ? -1 : 1))) {
            const k = `${m.kind}|${m.label.toLowerCase()}|${m.side ?? ''}`;
            const g = groups.get(k) ?? { kind: m.kind, label: m.label, side: m.side, unit: m.unit, first_value: m.value, first_on: m.measured_on, count: 0 };
            Object.assign(g, { last_value: m.value, last_on: m.measured_on, count: g.count + 1 }); groups.set(k, g);
          }
          return { discipline: tp.discipline ?? null, condition: tp.condition, icd10_codes: tp.icd10_codes, goals: tp.goals, status: tp.status, started_on: tp.started_on, ended_on: tp.ended_on,
            outcome_summary: tp.outcome_summary, author_name: authorName(tp.created_by),
            sessions_in_period: db.encounters.filter((e) => e.patient_id === p_patient_id && jhbDay(e.seen_at) >= (tp.started_on > p_period_from ? tp.started_on : p_period_from)
              && jhbDay(e.seen_at) <= (tp.ended_on && tp.ended_on < p_period_to ? tp.ended_on : p_period_to)
              && covers(tp.discipline ?? db.staff.find((x) => x.user_id === e.clinician_id)?.discipline, db.staff.find((x) => x.user_id === e.clinician_id)?.discipline)).length,
            scores: [...groups.values()] };
        }),
        text: { summary: (txt.summary ?? '').trim() || null, recommendations: (txt.recommendations ?? '').trim() || null, disciplines },
      };
      const row = { id: uuid(), patient_id: p_patient_id, funder_id: p_funder_id, period_from: p_period_from, period_to: p_period_to, snapshot, author: me.id, created_at: now(), last_sent_at: null };
      db.funder_reports.push(row);
      log(p_patient_id, 'create_funder_report', f.name);
      return { ...row };
    },
    record_funder_report_sent: ({ p_id }) => {
      clinicianOnly();
      const r0 = db.funder_reports.find((x) => x.id === p_id);
      if (!r0) throw new DbError('Report not found');
      r0.last_sent_at = now();
      log(r0.patient_id, 'send_funder_report', r0.snapshot.funder.name);
      return r0.last_sent_at;
    },
    delete_measure: ({ p_id }) => {
      clinicianOnly();
      const m = db.outcome_measures.find((x) => x.id === p_id);
      if (!m) throw new DbError('Score not found');
      if (m.recorded_by !== me.id || Date.parse(m.created_at) < Date.now() - 86400000) throw new DbError('Only the person who recorded a score can remove it, within a day. Record a new score instead.');
      db.outcome_measures = db.outcome_measures.filter((x) => x !== m);
      return null;
    },
    save_clinical_summary: ({ p_patient_id, p_allergies, p_chronic_conditions, p_current_medication }) => {
      clinicianOnly();
      const blank = (v) => (v && v.trim() ? v.trim() : null);
      const row = { patient_id: p_patient_id, allergies: blank(p_allergies), chronic_conditions: blank(p_chronic_conditions), current_medication: blank(p_current_medication), updated_at: now() };
      db.patient_clinical = db.patient_clinical.filter((c) => c.patient_id !== p_patient_id).concat(row);
      return null;
    },
    save_note: ({ p_note_id, p_patient_id, p_encounter_id, p_body, p_icd10_codes, p_amends_note_id }) => {
      clinicianOnly();
      if (p_note_id) {
        const n = db.clinical_notes.find((x) => x.id === p_note_id);
        if (!n || n.author !== me.id) throw new DbError('Only the author can edit a draft note');
        if (n.signed_at) throw new DbError('A signed note cannot be changed or deleted. Add an addendum instead.');
        Object.assign(n, { encounter_id: p_encounter_id, amends_note_id: p_amends_note_id, body: p_body ?? '', icd10_codes: p_icd10_codes ?? [], updated_at: now() });
        return { ...n };
      }
      const n = { id: uuid(), patient_id: p_patient_id, encounter_id: p_encounter_id, amends_note_id: p_amends_note_id ?? null, body: p_body ?? '', icd10_codes: p_icd10_codes ?? [], author: me.id, created_at: now(), updated_at: now(), signed_at: null };
      db.clinical_notes.push(n);
      return { ...n };
    },
    sign_note: ({ p_note_id }) => {
      clinicianOnly();
      const n = db.clinical_notes.find((x) => x.id === p_note_id);
      if (!n || n.author !== me.id) throw new DbError('Only the author can sign a note');
      if (n.signed_at) throw new DbError('A signed note cannot be changed or deleted. Add an addendum instead.');
      if (!n.body.trim()) throw new DbError('An empty note cannot be signed');
      n.signed_at = now();
      return { ...n };
    },
    delete_draft_note: ({ p_note_id }) => {
      clinicianOnly();
      const n = db.clinical_notes.find((x) => x.id === p_note_id);
      if (!n || n.author !== me.id) throw new DbError('Only the author can delete a draft note');
      if (n.signed_at) throw new DbError('A signed note cannot be changed or deleted. Add an addendum instead.');
      db.clinical_notes = db.clinical_notes.filter((x) => x !== n);
      return null;
    },
    whoami: () => [{ display_name: me.display_name, role: me.role, is_admin: me.is_admin, mfa_ok: verified || !db.practice_settings[0].require_mfa }],
    prefixes_locked: () => [{ file_prefix_locked: fileCounter > 0, invoice_prefix_locked: false }],
    staff_list: () => db.staff.map((s) => ({ ...s, email: me.is_admin ? s.email : null, is_me: s.user_id === me.id })),
    add_staff: ({ p_email, p_display_name, p_role, p_is_admin, p_hpcsa_no, p_discipline, p_job_title }) => {
      if (!me.is_admin) throw new DbError('Not allowed: only an admin can add staff');
      const email = p_email.trim().toLowerCase();
      const id = logins[email];
      if (!id) throw new DbError(`There's no login for ${p_email.trim()} yet. Create it in Supabase (Authentication → Users) first, then add them here.`);
      if (db.staff.some((s) => s.user_id === id)) throw new DbError(`${p_email.trim()} is already on the staff list`);
      const row = { user_id: id, display_name: p_display_name.trim(), role: p_role, is_admin: !!p_is_admin, hpcsa_no: p_hpcsa_no, active: true, email, discipline: p_discipline ?? null, job_title: p_job_title ?? null };
      db.staff.push(row);
      return row;
    },
    patient_documents: ({ p_patient_id }) => {
      const docs = db.documents.filter((d) => d.patient_id === p_patient_id && (me.role === 'clinician' || !isClinicalKind(d.kind)));
      if (me.role === 'clinician') log(p_patient_id, 'view_documents');
      return [...docs].sort((a, b) => (a.uploaded_at < b.uploaded_at ? 1 : -1));
    },
    add_document: (a) => {
      if (isClinicalKind(a.p_kind) && me.role !== 'clinician') throw new DbError('Not allowed: only clinicians can add clinical documents');
      const doc = { id: a.p_id, patient_id: a.p_patient_id, encounter_id: a.p_encounter_id, kind: a.p_kind, title: a.p_title, document_date: a.p_document_date,
        storage_path: `${a.p_patient_id}/${a.p_id}.${a.p_extension}`, mime_type: a.p_mime_type, size_bytes: a.p_size_bytes, uploaded_by: me.id, uploaded_at: now() };
      db.documents.push(doc);
      return doc;
    },
    log_document_open: ({ p_document_id }) => {
      const d = db.documents.find((x) => x.id === p_document_id);
      if (!d) throw new DbError('Document not found');
      log(d.patient_id, 'open_document', d.title);
      return null;
    },
  };

  function session(aal) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const amr = aal === 'aal2' ? [{ method: 'totp', timestamp: exp - 10 }, { method: 'password', timestamp: exp - 60 }] : [{ method: 'password', timestamp: exp - 60 }];
    const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: me.id, aal, amr, exp, role: 'authenticated', session_id: 's1', aud: 'authenticated', iss: 'fake', iat: exp - 3600 })}.sig`;
    return { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r' + aal, user: user() };
  }
  let verified = false;
  const user = () => ({ id: me.id, email: me.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: ts,
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Omnacare Administrative', created_at: ts, updated_at: ts }] });

  function handle({ method, url, headers, body, bodyBuffer }) {
    const u = new URL(url);
    const path = u.pathname;
    const json = (status, data) => ({ status, body: data === undefined ? '' : JSON.stringify(data) });
    try {
      // ---- Storage ----
      const signPost = /^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(path);
      if (method === 'POST' && signPost) {
        const key = `${signPost[1]}/${decodeURIComponent(signPost[2])}`;
        if (!storage.has(key)) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        return json(200, { signedURL: `/object/sign/${signPost[1]}/${signPost[2]}?token=fake` });
      }
      if (method === 'GET' && signPost) {
        const obj = storage.get(`${signPost[1]}/${decodeURIComponent(signPost[2])}`);
        if (!obj) return json(404, { message: 'Object not found' });
        return { status: 200, body: obj.bytes, contentType: obj.contentType };
      }
      const dl = /^\/storage\/v1\/object\/(?:authenticated\/)?(?!sign\/)([^/]+)\/(.+)$/.exec(path);
      if (method === 'GET' && dl) {
        const obj = storage.get(`${dl[1]}/${decodeURIComponent(dl[2])}`);
        if (!obj) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        return { status: 200, body: obj.bytes, contentType: obj.contentType };
      }
      const upload = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(path);
      if ((method === 'POST' || method === 'PUT') && upload) {
        const key = `${upload[1]}/${decodeURIComponent(upload[2])}`;
        if (storage.has(key) && headers['x-upsert'] !== 'true') return json(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
        if (upload[1] === 'exercise-images' && me.role !== 'clinician') return json(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
        if (upload[1] === 'patient-files' && !db.documents.some((d) => d.storage_path === key.slice('patient-files/'.length))) {
          return json(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
        }
        let bytes = bodyBuffer ?? Buffer.from(body ?? '');
        let contentType = headers['content-type'] || 'application/octet-stream';
        const boundary = /multipart\/form-data;\s*boundary=(.+)$/.exec(contentType)?.[1];
        if (boundary) {
          // supabase-js sends a Blob as multipart form data: keep just the file part
          const parts = bytes.toString('latin1').split('--' + boundary);
          const file = parts.find((p) => /filename=|Content-Type:/i.test(p.slice(0, p.indexOf('\r\n\r\n'))) && !/name="cacheControl"/.test(p));
          if (file) {
            const headEnd = file.indexOf('\r\n\r\n');
            contentType = /Content-Type:\s*([^\r\n]+)/i.exec(file.slice(0, headEnd))?.[1] ?? 'application/octet-stream';
            bytes = Buffer.from(file.slice(headEnd + 4, file.length - 2), 'latin1');
          }
        }
        storage.set(key, { bytes, contentType });
        return json(200, { Key: key, Id: uuid() });
      }

      // ---- Auth (password, then TOTP code 123456) ----
      if (path === '/auth/v1/token') return json(200, session(u.searchParams.get('grant_type') === 'refresh_token' && verified ? 'aal2' : 'aal1'));
      if (path === '/auth/v1/user') return json(200, user());
      if (path === '/auth/v1/factors/f1/challenge') return json(200, { id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
      if (path === '/auth/v1/factors/f1/verify') {
        if (JSON.parse(body || '{}').code !== '123456') return json(422, { code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
        verified = true;
        return json(200, session('aal2'));
      }
      if (path === '/auth/v1/logout') return json(204);
      if (!path.startsWith('/rest/v1/')) return json(404, { message: 'fake: not found' });

      // ---- PostgREST ----
      const name = path.slice('/rest/v1/'.length);
      const single = (headers.accept || '').includes('vnd.pgrst.object');
      const finish = (rows, select) => {
        const out = rows.map((r) => pick(r, select));
        if (single) {
          if (out.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
          return json(200, out[0]);
        }
        return json(200, out);
      };
      if (name.startsWith('rpc/')) {
        const fn = rpc[name.slice(4)];
        if (!fn) return json(404, { message: `fake: no rpc ${name}` });
        return json(200, fn(body ? JSON.parse(body) : {}));
      }
      if (!db[name] && !views[name]) return json(404, { message: `fake: no table ${name}` });
      const tableRows = () => (views[name] ? views[name]() : db[name]);
      const filters = parseFilters(u.searchParams);
      const select = u.searchParams.get('select');
      if (method === 'HEAD') {
        const n = db[name].filter((r) => filters.every((f) => f(r))).length;
        return { status: 200, body: '', headers: { 'content-range': `0-${Math.max(0, n - 1)}/${n}` } };
      }
      if (method === 'GET') {
        if (name === 'access_log' && !me.is_admin) return finish([], select);
        if (name === 'exercises' && me.role !== 'clinician') return finish([], select);
        let rows = tableRows().filter((r) => filters.every((f) => f(r)));
        rows = applyOrder(rows, u.searchParams.get('order'));
        const limit = u.searchParams.get('limit');
        const offset = Number(u.searchParams.get('offset') ?? 0);
        rows = rows.slice(offset, limit ? offset + Number(limit) : undefined);
        return finish(rows, select);
      }
      if (method === 'POST') {
        const input = JSON.parse(body);
        if (name === 'exercises' && me.role !== 'clinician') throw new DbError('new row violates row-level security policy for table "exercises"', 403, '42501');
        if (name === 'funders') for (const r of (Array.isArray(input) ? input : [input])) if (db.funders.some((e) => e.name.trim().toLowerCase() === String(r.name).trim().toLowerCase())) throw new DbError('duplicate key value violates unique constraint "funders_name_key"', 409, '23505');
        if (name === 'exercises') for (const r of (Array.isArray(input) ? input : [input])) if (db.exercises.some((e) => e.name.trim().toLowerCase() === String(r.name).trim().toLowerCase())) throw new DbError('duplicate key value violates unique constraint "exercises_name_key"', 409, '23505');
        const created = (Array.isArray(input) ? input : [input]).map((r) => {
          const row = { ...(defaults[name]?.() ?? {}), ...r };
          beforeInsert(name, row);
          afterWrite(name, row);
          db[name].push(row);
          if (name === 'invoice_lines') recalc(row.invoice_id);
          return row;
        });
        return finish(created, select);
      }
      if (method === 'PATCH') {
        const patch = JSON.parse(body);
        if (name === 'practice_settings' && !me.is_admin) return finish([], select);
        if (name === 'staff' && !me.is_admin) return finish([], select);
        if (name === 'billing_items' && !me.is_admin) return finish([], select);
        if (name === 'exercises' && me.role !== 'clinician') return finish([], select);
        if (name === 'invoices') for (const r of db.invoices.filter((x) => filters.every((f) => f(x)))) {
          if (r.status !== 'draft') throw new DbError(`Invoice ${r.number} is ${r.status}: it cannot be changed. Void it and issue a new one.`);
        }
        const rows = db[name].filter((r) => filters.every((f) => f(r)));
        rows.forEach((r) => {
          Object.assign(r, patch, 'updated_at' in r ? { updated_at: now() } : {});
          afterWrite(name, r);
        });
        return finish(rows, select);
      }
      if (method === 'DELETE') {
        if (filters.length === 0) throw new DbError('DELETE requires a WHERE clause', 400, '21000');   // Supabase's safeupdate guard
        const rows = db[name].filter((r) => filters.every((f) => f(r)));
        let deleted = rows;
        if (name === 'invoices') deleted = rows.filter((r) => r.status === 'draft');
        if (name === 'invoice_lines' && rows.some((l) => invOf(l.invoice_id)?.status !== 'draft')) throw new DbError('Lines of an issued or void invoice cannot be changed');
        if (name === 'payments' && rows.some((p) => invOf(p.invoice_id)?.status !== 'issued')) throw new DbError('Payments can only be recorded against issued invoices');
        if (name === 'claims' && rows.some((c) => db.payments.some((p) => p.claim_id === c.id))) throw new DbError('update or delete on table "claims" violates foreign key constraint', 409, '23503');
        if (name === 'appointments' && rows.some((a) => a.encounter_id || new Date(a.starts_at).getTime() < Date.now() - 86400000)) throw new DbError('Past or attended appointments are kept. Mark it as cancelled or no-show instead.');
        if (['patients', 'expenses', 'medical_aid_memberships', 'documents', 'authorisations', 'funders'].includes(name)) throw new DbError(`permission denied for table ${name}`, 403, '42501');
        db[name] = db[name].filter((r) => !deleted.includes(r));
        if (name === 'invoices') db.invoice_lines = db.invoice_lines.filter((l) => !deleted.some((d) => d.id === l.invoice_id));
        if (name === 'invoice_lines') new Set(deleted.map((d) => d.invoice_id)).forEach(recalc);
        return finish(deleted, select);
      }
      return json(405, { message: 'fake: method not allowed' });
    } catch (err) {
      return json(err.status ?? 400, { message: err.message, code: err.code ?? 'P0001' });
    }
  }

  /** Sign in as someone else against the same data (e.g. reception books, the doctor sees it). */
  const setUser = (who) => { me = people[who]; verified = false; };
  return { handle, db, storage, setUser };
}

module.exports = { createFakeSupabase };
