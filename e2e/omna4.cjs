// Omnacare phase 4 walkthrough: the patient master. Accounting hidden, file numbers typed in, payment details,
// cases with sessions and the 8-step status, a PMB case, the master list with filters and the Excel export,
// several documents at once, and switching accounting back on.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/omna4.cjs
const { createRequire } = require('node:module');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const req = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = req('playwright');
const { createFakeSupabase } = require('./fakeSupabase.cjs');

const BASE = process.env.APP_URL || 'http://localhost:4173/';
const OUT = 'screenshots';
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function check(cond, msg) {
  if (!cond) throw new Error('CHECK FAILED: ' + msg);
  console.log('  ok  ' + msg);
}

async function open(browser, as, viewport) {
  const fake = createFakeSupabase({ today, as });
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await ctx.route('https://fake.supabase.co/**', async (route) => {
    const r = route.request();
    const res = fake.handle({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData(), bodyBuffer: r.postDataBuffer() });
    await route.fulfill({ status: res.status, contentType: res.contentType ?? 'application/json', body: res.body, headers: res.headers });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (dlg) => dlg.accept());
  await page.goto(BASE + '#/');
  await page.getByLabel('Email').fill(`${as}@example.com`);
  await page.getByLabel('Password').fill('secret-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor();
  return { ctx, page, fake, errors };
}

async function newPatient(page, first, last, phone) {
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill(first);
  await page.getByLabel('Surname').fill(last);
  await page.getByLabel('Cellphone').fill(phone);
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: `${first} ${last}` }).waitFor();
  return page.url().split('#/patients/')[1];
}

const daysAgo = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const OT = '00000000-0000-0000-0000-0000000000b7';
const ST = '00000000-0000-0000-0000-0000000000b8';

function seed(fake) {
  fake.db.staff.push(
    { user_id: OT, display_name: 'Lindiwe Mokoena', role: 'clinician', is_admin: false, hpcsa_no: null, active: true, email: 'ot@example.com', discipline: 'occupational_therapy', job_title: 'Occupational Therapist' },
    { user_id: ST, display_name: 'Faatimah Essop', role: 'clinician', is_admin: true, hpcsa_no: null, active: true, email: 'st@example.com', discipline: 'speech_audiology', job_title: 'Speech Therapist & Audiologist' },
  );
  fake.db.funders.push({ id: 'f-dh', name: 'Discovery Health', kind: 'medical_aid', contact_person: null, phone: null, email: null, notes: null, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('reception, phone');
  const { ctx, page, fake, errors } = await open(browser, 'reception', { width: 390, height: 844 });
  seed(fake);
  await page.reload();
  await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor();
  await page.goto(BASE + '#/more');
  await page.getByRole('heading', { name: 'More' }).waitFor();
  check((await page.getByRole('link', { name: /Patient master/ }).count()) === 1, 'More has the patient master');
  check((await page.getByRole('link', { name: /^Billing|^Expenses|^Reports and export|^Price list/ }).count()) === 0, 'billing, expenses, reports and the price list are hidden');
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByText('New patient').waitFor();
  check((await page.getByText('New invoice').count()) === 0 && (await page.getByText('Log expense').count()) === 0, 'the New menu has no invoice or expense');
  await page.keyboard.press('Escape');
  await page.goto(BASE + '#/billing');
  await page.getByRole('heading', { name: 'Switched off' }).waitFor();
  check(true, 'going straight to Billing says it is switched off');

  // Register with their own file number and payment details
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('File number').fill('rb-001');
  await page.getByLabel('First name').fill('Thandi');
  await page.getByLabel('Surname').fill('Mokoena');
  await page.getByLabel('Cellphone').fill('082 555 0101');
  await page.getByLabel('Town').fill('Boksburg');
  await page.getByLabel('Payment type').selectOption('cash');
  await page.getByLabel('Cash rate (R per session)').fill('650');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: 'Thandi Mokoena' }).waitFor();
  const pid = page.url().split('#/patients/')[1];
  check((await page.getByText('RB-001').count()) >= 1, 'the typed file number is kept (in capitals)');
  check((await page.getByText('Boksburg').count()) === 1 && (await page.getByText(/R\s650,00 per session/).count()) === 1, 'town, payment type and cash rate show on the patient');
  await page.getByText('No cases yet').waitFor();

  // A cash OT case
  await page.getByRole('link', { name: '+ Case' }).click();
  await page.getByRole('heading', { name: 'New case' }).waitFor();
  await page.getByLabel('Discipline').selectOption('occupational_therapy');
  await page.getByLabel('Therapist').selectOption(OT);
  await page.getByLabel('Session length (min)').fill('45');
  await page.getByLabel('Sessions per week').fill('2');
  await page.getByLabel('Diagnosis').fill('CVA, left hemiparesis');
  await page.getByLabel('Total allocated').fill('10');
  await page.getByLabel('Previous completed').fill('3');
  await page.locator('.checklist li', { hasText: 'Consent form' }).getByRole('button', { name: 'Today' }).click();
  await page.locator('.checklist li', { hasText: 'SOS' }).getByRole('button', { name: 'Today' }).click();
  await page.getByText('Status (25% complete)').waitFor();
  check(true, 'ticking off steps shows the % complete as you go');
  await page.getByLabel('Commission').check();
  await page.getByLabel('Notes / actions').fill('Chase FA from Dr Naidoo');
  await page.screenshot({ path: `${OUT}/omna4-01-case.png`, fullPage: true });
  await page.getByRole('button', { name: 'Add case' }).click();
  await page.getByRole('heading', { name: 'Thandi Mokoena' }).waitFor();
  const card = page.locator('.case-card', { hasText: 'Occupational therapy' });
  await card.waitFor();
  check((await card.getByText('3 of 10 done · 7 left').count()) === 1, 'the case shows sessions done and left');
  check((await card.getByText('25% · next: FA').count()) === 1, 'and the status with the next step');
  check(fake.db.cases.length === 1 && fake.db.cases[0].commission && fake.db.cases[0].action_note === 'Chase FA from Dr Naidoo', 'saved with commission and the note');

  // A speech therapy case with a PMB authorisation
  await page.getByRole('link', { name: '+ Case' }).click();
  await page.getByLabel('Discipline').selectOption('speech_therapy');
  await page.getByLabel('Therapist').selectOption(ST);
  await page.getByLabel('PMB / medical aid authorisation').check();
  await page.getByLabel('Medical aid or funder').selectOption('f-dh');
  await page.getByLabel('PMB auth no.').fill('PMB-7781');
  await page.getByLabel('From', { exact: true }).fill(daysAgo(5));
  await page.getByLabel('To', { exact: true }).fill(daysAgo(-60));
  await page.getByLabel(/Total allocated/).fill('12');
  await page.getByLabel('Previous completed').fill('2');
  await page.getByRole('button', { name: 'Add case' }).click();
  await page.locator('.case-card', { hasText: 'Speech therapy' }).waitFor();
  check(fake.db.authorisations.some((a) => a.reference === 'PMB-7781' && a.sessions_authorised === 12 && a.discipline === 'speech_therapy'), 'the PMB authorisation is saved with the case');
  check((await page.locator('.case-card', { hasText: 'Speech therapy' }).getByText(/PMB PMB-7781 · Discovery Health/).count()) === 1, 'the case shows its PMB number and funder');
  await page.screenshot({ path: `${OUT}/omna4-02-patient.png`, fullPage: true });

  // Only one active case per discipline
  await page.getByRole('link', { name: '+ Case' }).click();
  await page.getByLabel('Discipline').selectOption('occupational_therapy');
  await page.getByRole('button', { name: 'Add case' }).click();
  await page.getByText(/already has an active occupational therapy case/).waitFor();
  check(true, 'a second active case in the same discipline is refused, in words');

  // Several documents at once
  await page.goto(BASE + `#/patients/${pid}`);
  await page.getByRole('heading', { name: 'Documents', exact: true }).waitFor();
  await page.locator('section', { has: page.getByRole('heading', { name: 'Documents', exact: true }) }).getByRole('button', { name: '+ Add' }).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  await page.getByTestId('file-picker').setInputFiles(['auth-page-1', 'auth-page-2', 'ma-form'].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: png })));
  await page.getByText('3 files ready.').waitFor();
  await page.getByLabel('What are they?').selectOption('authorisation_letter');
  await page.getByRole('button', { name: 'Save 3 documents' }).click();
  await page.getByText('Authorisation letter: auth-page-1').waitFor();
  check(fake.db.documents.filter((x) => x.patient_id === pid && x.kind === 'authorisation_letter').length === 3, 'three files upload as three documents, named after the files');
  check(!(await page.locator('select#d-kind option[value="clinical_info_sheet"]').count()), 'reception isn’t offered clinical information sheets');

  // The master list
  await page.goto(BASE + '#/master');
  await page.getByRole('heading', { name: 'Patient master' }).waitFor();
  await page.getByText('2 cases').waitFor();
  await page.getByRole('tab', { name: 'Status not complete' }).click();
  await page.getByText('2 cases').waitFor();
  await page.getByLabel('Discipline').selectOption('speech_therapy');
  await page.getByText('1 case', { exact: true }).waitFor();
  check(true, 'the list filters by status and discipline');
  await page.getByLabel('Discipline').selectOption('');
  await page.getByRole('tab', { name: 'All', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  const lines = csv.replace('﻿', '').trim().split('\r\n');
  check(dl.suggestedFilename() === `Omnacare-patient-master-${today}.csv`, 'the export downloads as a CSV for Excel');
  check(lines[0].startsWith('File No.,Name,Gender') && lines[0].includes('Consent form,SOS,FA,AMTP draft,MA application form,AMTP final,PMB submitted,Authorisation received,% Compl'), 'with the sheet’s columns in its order');
  check(lines.length === 3 && lines.some((l) => l.includes('RB-001,Thandi Mokoena') && l.includes('Occupational therapy') && l.includes('25%,Yes')), 'one row per case, with the status and commission');
  await page.screenshot({ path: `${OUT}/omna4-03-master-phone.png`, fullPage: true });
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('admin, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  seed(dsk.fake);
  const t = new Date().toISOString();
  const mk = (first, last, file) => { const id = crypto.randomUUID(); dsk.fake.db.patients.push({ id, file_no: file, first_name: first, last_name: last, preferred_name: null, id_number: null, passport_no: null, date_of_birth: '1950-01-01', sex: 'female', phone: '072 000 0000', alt_phone: null, email: null, address: 'Boksburg', town: 'Boksburg', payment_type: 'medical_aid', cash_rate_cents: null, language: null, next_of_kin_name: null, next_of_kin_phone: null, next_of_kin_relationship: null, admin_notes: null, referrer_id: null, archived: false, created_at: t, updated_at: t }); return id; };
  const cases = [['Ruth', 'Ndlovu', 'OC-00101', 'physiotherapy', '00000000-0000-0000-0000-00000000000d', 3], ['Sipho', 'Dlamini', 'OC-00102', 'occupational_therapy', OT, 8], ['Ruth', 'Ndlovu', 'OC-00101', 'speech_therapy', ST, 5]];
  const ids = {};
  for (const [f, l, file, disc, ther, steps] of cases) {
    ids[file] = ids[file] ?? mk(f, l, file);
    const dates = ['consent_on', 'sos_on', 'fa_on', 'amtp_draft_on', 'ma_app_on', 'amtp_final_on', 'pmb_submitted_on', 'auth_received_on'].slice(0, steps);
    dsk.fake.db.cases.push({ id: crypto.randomUUID(), patient_id: ids[file], discipline: disc, therapist_id: ther, start_date: daysAgo(30), active: true, session_minutes: 45, sessions_per_week: 2, diagnosis: null, icd10_codes: [],
      authorisation_id: null, sessions_allocated: 12, sessions_previous: steps, commission: steps > 4, assessment_invoice: steps === 8 ? 'complete' : 'pending', action_note: steps < 8 ? 'Follow up PMB' : null,
      ...Object.fromEntries(dates.map((k) => [k, daysAgo(20)])), consent_on: daysAgo(25), created_at: t, updated_at: t });
  }
  await dsk.page.goto(BASE + '#/master');
  await dsk.page.reload();
  await dsk.page.locator('.master-table tbody tr').first().waitFor();
  check((await dsk.page.locator('.master-table tbody tr').count()) === 3, 'on a laptop the master list is a table, like the sheet');
  check((await dsk.page.locator('.rail').getByRole('link', { name: 'Master list' }).count()) === 1 && (await dsk.page.locator('.rail').getByRole('link', { name: 'Billing' }).count()) === 0, 'the side menu shows the master list instead of Billing');
  await dsk.page.screenshot({ path: `${OUT}/omna4-04-master-desktop.png` });
  // Switching accounting back on
  await dsk.page.goto(BASE + '#/settings');
  await dsk.page.getByLabel('Use billing and accounting').check();
  await dsk.page.getByRole('button', { name: /Save/ }).last().click();
  await dsk.page.locator('.rail').getByRole('link', { name: 'Billing' }).waitFor();
  check(dsk.fake.db.practice_settings[0].use_accounting === true, 'an admin can switch billing and accounting back on, and Billing returns');
  check(dsk.errors.length === 0, `no page errors on desktop (${dsk.errors.join('; ')})`);
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
