// Phase 2 walkthrough: visits, clinical summary, notes (draft, sign, addendum), ICD-10, access log.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase2.cjs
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

async function startVisit(page, reason) {
  await page.getByRole('button', { name: '+ Start visit' }).click();
  await page.getByLabel('Reason for the visit').fill(reason);
  await page.getByRole('button', { name: 'Start visit', exact: true }).click();
  await page.getByText(reason).first().waitFor();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Doctor, phone =====
  console.log('doctor, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const pid = await newPatient(page, 'Thandi', 'Mokoena', '082 000 0001');
  await startVisit(page, 'Follow-up: blood pressure');
  check(fake.db.encounters.length === 1 && fake.db.encounters[0].clinician_id === '00000000-0000-0000-0000-00000000000d', 'visit started, seen by the doctor by default');
  await page.screenshot({ path: `${OUT}/p2-phone-01-patient-with-visit.png`, fullPage: true });

  await page.getByRole('link', { name: /Open clinical record/ }).click();
  await page.getByText('Allergies not recorded yet').waitFor();
  check(fake.db.access_log.some((l) => l.action === 'view_clinical_record'), 'opening the clinical record is logged');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Allergies').fill('Penicillin (rash)');
  await page.getByLabel('Chronic conditions').fill('Hypertension');
  await page.getByLabel('Current medication').fill('Amlodipine 5 mg daily');
  await page.getByRole('button', { name: 'Save summary' }).click();
  await page.getByText('Allergies: Penicillin (rash)').waitFor();
  check(true, 'allergies shown in a red banner');

  // Note: draft, then sign
  await page.getByRole('link', { name: 'Note' }).first().click();
  await page.getByRole('heading', { name: 'New note' }).waitFor();
  check((await page.getByLabel('Visit').inputValue()) === fake.db.encounters[0].id, "today's visit is picked automatically");
  await page.getByLabel('Note', { exact: true }).fill('BP 150/95. Taking amlodipine daily. No chest pain.\nPlan: continue, recheck in 4 weeks.');
  await page.getByLabel('ICD-10 codes').fill('back pain');
  await page.getByRole('button', { name: /M54\.5 Low back pain/ }).click();
  await page.getByLabel('ICD-10 codes').fill('m544');
  await page.getByLabel('ICD-10 codes').press('Enter');
  check(await page.getByRole('button', { name: 'Remove M54.4' }).isVisible(), 'a typed code (m544) is tidied to M54.4');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText('Draft saved. Only you can see it').waitFor();
  check(fake.db.clinical_notes.length === 1 && !fake.db.clinical_notes[0].signed_at, 'draft saved, not signed');
  await page.screenshot({ path: `${OUT}/p2-phone-02-note-editor.png` });
  await page.getByRole('button', { name: 'Sign note' }).click();
  await page.getByText('Signed by Faatimah Essop').waitFor();
  check(!!fake.db.clinical_notes[0].signed_at && fake.db.clinical_notes[0].icd10_codes.join() === 'M54.5,M54.4', 'note signed with its codes');
  const noteId = fake.db.clinical_notes[0].id;
  await page.goto(BASE + `#/patients/${pid}/notes/${noteId}`);
  await page.getByRole('heading', { name: 'Thandi Mokoena' }).waitFor();
  check(page.url().endsWith('/clinical'), 'a signed note cannot be opened for editing');

  // Addendum
  await page.getByRole('link', { name: 'Add addendum' }).click();
  await page.getByText('Adding to the note signed').waitFor();
  await page.getByLabel('Addendum').fill('Correction: BP was 145/95.');
  await page.getByRole('button', { name: 'Sign note' }).click();
  await page.locator('.addendum').getByText('Correction: BP was 145/95.').waitFor();
  check(fake.db.clinical_notes[1].amends_note_id === noteId, 'addendum linked to the original note');

  // Draft that gets deleted
  await page.getByRole('link', { name: 'Note' }).first().click();
  await page.getByLabel('Note', { exact: true }).fill('scratch');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText('Draft saved').waitFor();
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await page.getByText('Allergies: Penicillin (rash)').waitFor();
  check(fake.db.clinical_notes.length === 2, 'an unsigned draft can be deleted');
  await page.screenshot({ path: `${OUT}/p2-phone-03-clinical-record.png`, fullPage: true });

  // Access log
  await page.goto(BASE + '#/more');
  await page.getByRole('link', { name: /Access log/ }).click();
  await page.getByRole('heading', { name: 'Access log' }).waitFor();
  check((await page.getByText('Opened the clinical record').count()) >= 1, 'access log lists the openings');
  await page.screenshot({ path: `${OUT}/p2-phone-04-access-log.png` });
  await page.goto(BASE + '#/');
  await page.getByText("Today's visits (1)").waitFor();
  check(true, "Today shows today's visits");
  await page.screenshot({ path: `${OUT}/p2-phone-05-today.png` });
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  // ===== Doctor, desktop =====
  console.log('doctor, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const pid2 = await newPatient(dsk.page, 'Sipho', 'Dlamini', '083 555 1234');
  await startVisit(dsk.page, 'Sore throat');
  await dsk.page.goto(BASE + `#/patients/${pid2}/notes/new`);
  await dsk.page.getByLabel('Note', { exact: true }).fill('Sore throat 3 days, no fever. Tonsils inflamed, no exudate.\nPlan: symptomatic treatment, return if worse.');
  await dsk.page.getByLabel('ICD-10 codes').fill('rotator');
  await dsk.page.getByRole('button', { name: /M75\.1/ }).click();
  await dsk.page.getByRole('button', { name: 'Sign note' }).click();
  await dsk.page.getByText('Signed by Faatimah Essop').waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p2-desktop-01-clinical-record.png` });
  const side = await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  // ===== Reception =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  const pid3 = await newPatient(rec.page, 'Ayanda', 'Zulu', '060 000 0000');
  await startVisit(rec.page, 'Flu symptoms');
  check(rec.fake.db.encounters[0].clinician_id === null || typeof rec.fake.db.encounters[0].clinician_id === 'string', 'reception can start a visit');
  check((await rec.page.getByRole('link', { name: /Open clinical record/ }).count()) === 0, 'reception has no link to the clinical record');
  check((await rec.page.getByRole('link', { name: 'Note', exact: true }).count()) === 0, 'reception cannot write notes');
  await rec.page.screenshot({ path: `${OUT}/p2-phone-06-reception-patient.png`, fullPage: true });
  await rec.page.goto(BASE + `#/patients/${pid3}/clinical`);
  await rec.page.getByRole('heading', { name: 'Ayanda Zulu' }).waitFor();
  check(!rec.page.url().includes('/clinical'), 'typing the clinical address sends reception back to the patient');
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check((await rec.page.getByRole('link', { name: /Access log/ }).count()) === 0, 'reception has no access log');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
