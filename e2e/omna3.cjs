// Omnacare phase 3 walkthrough: funders, authorisations with sessions used and warnings, and the funder progress report.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/omna3.cjs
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

const daysAgo = (n) => {
  const x = new Date(); x.setDate(x.getDate() - n);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
const NAROTAM = '00000000-0000-0000-0000-0000000000a1';

function seedPatient(fake) {
  fake.db.staff.push({ user_id: NAROTAM, display_name: 'Dr A.H. Narotam', role: 'clinician', is_admin: true, hpcsa_no: null, active: true, email: 'narotam@example.com', discipline: 'physiotherapy', job_title: 'Medical Doctor & Physiotherapist' });
  fake.db.patients.push({ id: 'p-ruth', file_no: 'OC-00001', first_name: 'Ruth', last_name: 'Ndlovu', preferred_name: null, id_number: null, passport_no: null, date_of_birth: '1948-03-02', sex: 'female',
    phone: '072 000 0004', alt_phone: null, email: null, address: '12 Oak Street, Boksburg', language: null, next_of_kin_name: null, next_of_kin_phone: null, next_of_kin_relationship: null,
    admin_notes: null, referrer_id: null, archived: false, created_at: daysAgo(40) + 'T08:00:00Z', updated_at: daysAgo(40) + 'T08:00:00Z', search_text: 'ruth ndlovu oc-00001' });
  [20, 10].forEach((n) => fake.db.encounters.push({ id: crypto.randomUUID(), patient_id: 'p-ruth', seen_at: `${daysAgo(n)}T08:00:00Z`, kind: 'home_visit', reason: 'Physio', clinician_id: NAROTAM, created_at: `${daysAgo(n)}T08:00:00Z`, updated_at: `${daysAgo(n)}T08:00:00Z` }));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Reception: funders and authorisations =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  seedPatient(rec.fake);
  rec.page.removeAllListeners('dialog');
  rec.page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('Captured twice') : d.accept()));
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('link', { name: /^Funders/ }).click();
  await rec.page.getByRole('heading', { name: 'No funders yet' }).waitFor();
  await rec.page.getByRole('button', { name: 'Add', exact: true }).click();
  await rec.page.getByLabel('Name', { exact: true }).fill('Discovery Health case management');
  await rec.page.getByLabel('Kind').selectOption('case_manager');
  await rec.page.getByLabel(/^Contact person/).fill('Ms Pillay');
  await rec.page.getByLabel(/^Email/).fill('cm@example.com');
  await rec.page.getByRole('button', { name: 'Add funder' }).click();
  await rec.page.locator('.list-row').filter({ hasText: 'Discovery Health case management' }).waitFor();
  check(rec.fake.db.funders.length === 1, 'reception adds a funder');

  await rec.page.goto(BASE + '#/patients/p-ruth');
  await rec.page.getByRole('heading', { name: 'Funding and authorisations' }).waitFor();
  const addAuth = async (discipline, ref, n, before) => {
    await rec.page.getByRole('button', { name: '+ Authorisation' }).click();
    await rec.page.getByLabel('Funder', { exact: true }).selectOption({ label: 'Discovery Health case management' });
    await rec.page.getByLabel('Discipline', { exact: true }).selectOption(discipline);
    await rec.page.getByLabel(/^Authorisation no/).fill(ref);
    await rec.page.getByLabel('Sessions authorised').fill(String(n));
    await rec.page.getByLabel(/^Already used/).fill(String(before));
    await rec.page.getByLabel('Valid from').fill(daysAgo(30));
    await rec.page.getByLabel('Valid to').fill(daysAgo(-30));
    await rec.page.getByLabel('Name', { exact: false }).last().fill('Ms Pillay');
    await rec.page.getByRole('button', { name: 'Add authorisation' }).click();
    await rec.page.getByText(new RegExp(ref)).first().waitFor();
  };
  await rec.page.getByRole('button', { name: '+ Authorisation' }).click();
  await rec.page.getByRole('button', { name: 'Add authorisation' }).click();
  await rec.page.getByText('Choose the funder.').waitFor();
  check(true, 'an authorisation needs a funder');
  await rec.page.getByRole('button', { name: 'Close' }).click();
  await addAuth('physiotherapy', 'AUTH-123', 4, 1);
  await rec.page.getByText('3 of 4 sessions used · 1 left', { exact: false }).waitFor();
  check((await rec.page.locator('.auth-card').filter({ hasText: 'AUTH-123' }).getByText('Running low').count()) === 1, 'sessions used: 1 before plus 2 physio visits; running low is flagged');
  await addAuth('speech_therapy', 'AUTH-124', 10, 0);
  await rec.page.getByText('0 of 10 sessions used', { exact: false }).waitFor();
  check(true, 'speech sessions are counted separately from physio');
  await addAuth('occupational_therapy', 'AUTH-125', 6, 0);
  await rec.page.locator('.auth-card').filter({ hasText: 'AUTH-125' }).getByRole('button', { name: 'Cancel' }).click();
  await rec.page.getByRole('button', { name: /Show expired and cancelled \(1\)/ }).waitFor();
  check(rec.fake.db.authorisations.find((a) => a.reference === 'AUTH-125').cancel_reason === 'Captured twice', 'an authorisation is cancelled with a reason, not deleted');
  await rec.page.screenshot({ path: `${OUT}/o3-phone-01-funding.png`, fullPage: true });
  await rec.page.goto(BASE + '#/');
  await rec.page.getByRole('heading', { name: 'Authorisations to watch (1)' }).waitFor();
  check((await rec.page.getByText(/Ruth Ndlovu · Physiotherapy · Discovery Health case management · AUTH-123/).count()) === 1, 'Today lists the authorisation running low');
  await rec.page.screenshot({ path: `${OUT}/o3-phone-02-today.png` });
  check(rec.errors.length === 0, `no page errors for reception (${rec.errors.join('; ')})`);
  const funders = rec.fake.db.funders, auths = rec.fake.db.authorisations;
  await rec.ctx.close();

  // ===== Clinician: the funder report =====
  console.log('clinical director, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  seedPatient(fake);
  fake.db.funders.push(...funders);
  fake.db.authorisations.push(...auths);
  const me = fake.db.staff.find((s) => s.display_name === 'Faatimah Essop').user_id;
  const plan = (id, by, discipline, condition, goals) => fake.db.treatment_plans.push({ id, patient_id: 'p-ruth', condition, icd10_codes: discipline === 'physiotherapy' ? ['I69.4'] : [], goals, planned_sessions: 12,
    started_on: daysAgo(30), status: 'active', ended_on: null, outcome_summary: null, referrer_id: null, discipline, created_by: by, created_at: daysAgo(30), updated_at: daysAgo(30) });
  plan('pl-pt', NAROTAM, 'physiotherapy', 'Left hemiplegia after stroke', 'Walk 50 m with a frame\nStairs with one rail');
  plan('pl-st', me, 'speech_audiology', 'Dysphagia after stroke', 'Safe soft diet');
  [[25, 30], [5, 42]].forEach(([n, v]) => fake.db.outcome_measures.push({ id: crypto.randomUUID(), patient_id: 'p-ruth', plan_id: 'pl-pt', measured_on: daysAgo(n), kind: 'function', label: 'Berg', side: null, value: v, scale_max: 56, unit: '/56', notes: null, recorded_by: 'x', created_at: daysAgo(n) + 'T09:00:00Z' }));
  await page.goto(BASE + '#/patients/p-ruth/team');
  await page.reload();
  await page.getByRole('heading', { name: 'Plans by discipline' }).waitFor();
  await page.getByText('Funded: 3 of 4 · Discovery Health case management · running low').waitFor();
  check(true, 'the team view shows each discipline\'s funding');
  await page.getByRole('link', { name: '+ Funder report' }).click();
  await page.getByLabel(/^Summary/).waitFor();
  check((await page.getByLabel('For', { exact: true }).inputValue()) === funders[0].id, 'the funder is filled in from the authorisations');
  check((await page.locator('legend.discipline-legend').allInnerTexts()).join('|') === 'Physiotherapy|Speech therapy & audiology', 'a section per discipline; the speech authorisation folds into the speech & audiology plan');
  await page.getByLabel(/^Summary/).fill('Ruth is making steady progress at home with the team.');
  await page.locator('#fr-physiotherapy-progress').fill('Walking 20 m with a frame and supervision; Berg up from 30 to 42.');
  await page.locator('#fr-physiotherapy-req').fill('6');
  await page.locator('#fr-speech_audiology-progress').fill('Managing a soft diet; still coughing on thin fluids.');
  await page.getByLabel(/^Recommendations/).fill('Continue physiotherapy and speech therapy for four weeks, then review for discharge.');
  await page.screenshot({ path: `${OUT}/o3-phone-03-report-editor.png`, fullPage: true });
  await page.getByRole('button', { name: 'Create report' }).click();
  await page.locator('#funder-reports .plan').first().waitFor();
  const r = fake.db.funder_reports[0];
  check(r.snapshot.authorisations.length === 2 && r.snapshot.plans.length === 2 && Object.keys(r.snapshot.text.disciplines).join() === 'physiotherapy,speech_audiology', 'the report froze the authorisations, both plans and the filled-in disciplines');
  check((await page.getByText(/asks for 6 physiotherapy sessions/).count()) === 1, 'the card shows what is being asked for');
  check(fake.db.access_log.some((l) => l.action === 'create_funder_report'), 'writing it is logged');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#funder-reports .plan').first().getByRole('button', { name: 'PDF' }).click()]);
  check(dl.suggestedFilename() === `Funder-report-Ruth-Ndlovu-${today}.pdf`, 'PDF named for the patient and the day');
  await dl.saveAs(`${OUT}/o3-funder-report.pdf`);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('#funder-reports .plan').first().getByRole('button', { name: 'Send' }).click()]);
  check(!!dl2, 'Send falls back to a download where files can\'t be shared');
  const mail = await page.getByRole('link', { name: 'Email cm@example.com' }).getAttribute('href');
  check(mail.startsWith('mailto:cm@example.com?subject=Progress%20report'), 'an email link to the case manager');
  check(fake.db.access_log.some((l) => l.action === 'send_funder_report'), 'sending it is logged');
  await page.screenshot({ path: `${OUT}/o3-phone-04-team.png`, fullPage: true });
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop');
  const dsk = await open(browser, 'reception', { width: 1366, height: 768 });
  seedPatient(dsk.fake);
  dsk.fake.db.funders.push(...funders);
  dsk.fake.db.authorisations.push(...auths);
  await dsk.page.goto(BASE + '#/patients/p-ruth');
  await dsk.page.reload();
  await dsk.page.getByRole('heading', { name: 'Funding and authorisations' }).waitFor();
  await dsk.page.locator('.auth-card').first().scrollIntoViewIfNeeded();
  await dsk.page.screenshot({ path: `${OUT}/o3-desktop-01-funding.png` });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
