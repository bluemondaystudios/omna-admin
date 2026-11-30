// Physio phase 3 walkthrough: referring practitioners, "referred by" on patients and plans, progress and discharge letters.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase8.cjs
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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Reception: practitioners and "referred by" =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('link', { name: /Referring practitioners/ }).click();
  await rec.page.getByRole('heading', { name: 'No referring practitioners yet' }).waitFor();
  await rec.page.getByRole('button', { name: 'Add', exact: true }).click();
  await rec.page.getByLabel('Name', { exact: true }).fill('Dr A.H. Narotam');
  await rec.page.getByLabel(/^Profession/).fill('GP');
  await rec.page.getByLabel(/^Practice( \(optional\))?$/).fill('Vitastar Medical Centre');
  await rec.page.getByLabel(/^Email/).fill('narotam@example');
  await rec.page.getByRole('button', { name: 'Add practitioner' }).click();
  await rec.page.getByText('That email address looks incomplete.').waitFor();
  await rec.page.getByLabel(/^Email/).fill('narotam@example.com');
  await rec.page.getByRole('button', { name: 'Add practitioner' }).click();
  await rec.page.locator('.list-row').filter({ hasText: 'Dr A.H. Narotam' }).waitFor();
  check(rec.fake.db.referrers.length === 1, 'reception adds a referring practitioner');
  await rec.page.screenshot({ path: `${OUT}/p8-phone-01-referrers.png` });

  // "+ New" from inside the patient form adds and selects the practitioner, without saving the patient
  await rec.page.goto(BASE + '#/patients/new');
  await rec.page.getByLabel('First name').fill('Lerato');
  await rec.page.getByLabel('Surname').fill('Dlamini');
  await rec.page.getByLabel('Cellphone').fill('073 000 0003');
  await rec.page.getByRole('button', { name: '+ New' }).click();
  const dlg = rec.page.getByRole('dialog', { name: 'New referring practitioner' });
  await dlg.getByLabel('Name', { exact: true }).fill('Dr T. Mokoena');
  await dlg.getByLabel(/^Profession/).fill('Orthopaedic surgeon');
  await dlg.getByRole('button', { name: 'Add practitioner' }).click();
  await dlg.waitFor({ state: 'hidden' });
  check(rec.fake.db.patients.length === 0, 'adding a practitioner does not save the patient form');
  check((await rec.page.getByLabel(/^Referred by/).locator('option:checked').innerText()).startsWith('Dr T. Mokoena'), 'the new practitioner is selected');
  await rec.page.getByRole('button', { name: 'Save patient' }).click();
  await rec.page.getByRole('heading', { name: 'Lerato Dlamini' }).waitFor();
  check((await rec.page.getByText('Dr T. Mokoena · Orthopaedic surgeon').count()) === 1, 'the patient page shows who referred them');
  check(rec.fake.db.patients[0].referrer_id === rec.fake.db.referrers.find((r) => r.name === 'Dr T. Mokoena').id, 'saved on the patient');
  check(rec.errors.length === 0, `no page errors for reception (${rec.errors.join('; ')})`);
  await rec.ctx.close();

  // ===== Physio: plan with referrer, progress and discharge letters =====
  console.log('physio, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  fake.db.referrers.push({ id: 'r0000000-0000-0000-0000-000000000001', name: 'Dr A.H. Narotam', profession: 'GP', practice: 'Vitastar Medical Centre', practice_no: null,
    phone: '010 500 0323', email: 'narotam@example.com', address: null, active: true, created_at: daysAgo(30), updated_at: daysAgo(30) });
  fake.db.staff.find((s) => s.role === 'clinician').hpcsa_no = 'PT 0123456';
  const pid = await newPatient(page, 'Thabo', 'Molefe', '072 000 0001');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel(/^Referred by/).selectOption({ label: 'Dr A.H. Narotam · GP, Vitastar Medical Centre' });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByText('Dr A.H. Narotam · GP, Vitastar Medical Centre').waitFor();
  await page.getByRole('button', { name: '+ Start visit' }).click();
  await page.getByLabel('Reason for the visit').fill('Knee rehab');
  await page.getByRole('button', { name: 'Start visit', exact: true }).click();
  await page.getByText('Knee rehab').first().waitFor();
  await page.goto(BASE + `#/patients/${pid}/clinical`);
  await page.getByRole('button', { name: '+ Plan' }).click();
  check((await page.getByLabel(/^Referred by/).inputValue()) === 'r0000000-0000-0000-0000-000000000001', 'a new plan starts with the patient\'s referrer');
  await page.getByLabel('Condition').fill('Right knee: ACL reconstruction');
  await page.getByLabel(/^Planned sessions/).fill('10');
  await page.getByLabel('Started').fill(daysAgo(28));
  await page.getByRole('button', { name: 'Start plan' }).click();
  await page.getByText(/Referred by/).first().waitFor();
  const plan = fake.db.treatment_plans[0];
  check(plan.referrer_id === 'r0000000-0000-0000-0000-000000000001', 'the plan records the referrer');

  // Earlier sessions and scores
  [[21, 7, 85], [14, 5, 100], [7, 3, 112]].forEach(([n, pain, flex]) => {
    fake.db.encounters.push({ id: crypto.randomUUID(), patient_id: pid, seen_at: `${daysAgo(n)}T09:00:00Z`, kind: 'in_person', reason: 'Knee rehab', clinician_id: null, created_at: `${daysAgo(n)}T09:00:00Z`, updated_at: `${daysAgo(n)}T09:00:00Z` });
    const base = { patient_id: pid, plan_id: plan.id, measured_on: daysAgo(n), notes: null, recorded_by: 'x', created_at: `${daysAgo(n)}T09:30:00Z` };
    fake.db.outcome_measures.push(
      { ...base, id: crypto.randomUUID(), kind: 'pain', label: 'Pain', side: null, value: pain, scale_max: 10, unit: '/10' },
      { ...base, id: crypto.randomUUID(), kind: 'rom', label: 'Knee flexion', side: 'right', value: flex, scale_max: null, unit: '°' },
    );
  });
  await page.reload();
  await page.getByRole('heading', { name: 'No letters yet' }).waitFor();

  // A letter without a plan or words is refused
  await page.getByRole('link', { name: '+ Letter' }).click();
  await page.getByLabel(/^Treatment plan/).selectOption('');
  await page.getByRole('button', { name: 'Create letter' }).click();
  await page.getByText('Write something in the letter, or link it to a treatment plan.').waitFor();
  check(true, 'an empty letter is refused');
  await page.goBack();

  // Progress report from the plan
  await page.getByRole('link', { name: 'Write report' }).click();
  await page.getByLabel(/^Treatment provided/).waitFor();
  check((await page.getByRole('radio', { name: 'Progress report' }).getAttribute('aria-checked')) === 'true', 'an active plan gets a progress report');
  check((await page.getByLabel(/^To/).inputValue()) === 'r0000000-0000-0000-0000-000000000001', 'addressed to the plan\'s referrer');
  check((await page.getByText('7/10 → 3/10, improved by 4').count()) === 1, 'the scores to be included are previewed');
  await page.getByLabel(/^Treatment provided/).fill('Progressive quadriceps and hamstring strengthening, gait retraining, swelling management.');
  await page.getByLabel(/^Recommendations/).fill('Continue twice weekly for four weeks, then reassess for return-to-running.');
  await page.screenshot({ path: `${OUT}/p8-phone-02-letter-editor.png`, fullPage: true });
  await page.getByRole('button', { name: 'Create letter' }).click();
  await page.getByRole('heading', { name: 'Progress report', level: 3 }).waitFor();
  const letter = fake.db.report_letters[0];
  check(letter.snapshot.plan.sessions_done === 4 && letter.snapshot.scores.length === 2 && letter.snapshot.referrer.name === 'Dr A.H. Narotam', 'the letter froze the sessions, scores and referrer');
  check(fake.db.access_log.some((l) => l.action === 'create_report'), 'writing it is logged');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.plan').filter({ hasText: 'Progress report' }).getByRole('button', { name: 'PDF' }).click()]);
  check(dl.suggestedFilename() === `Progress-report-Thabo-Molefe-${today}.pdf`, 'PDF named for the report, patient and day');
  await dl.saveAs(`${OUT}/p8-letter.pdf`);
  check(fs.readFileSync(`${OUT}/p8-letter.pdf`).slice(0, 5).toString() === '%PDF-', 'a real PDF');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('.plan').filter({ hasText: 'Progress report' }).getByRole('button', { name: 'Send' }).click()]);
  check(!!dl2, 'Send falls back to a download where files can\'t be shared');
  const mail = await page.getByRole('link', { name: 'Email Dr A.H. Narotam' }).getAttribute('href');
  check(mail.startsWith('mailto:narotam@example.com?subject=Progress%20report') && mail.includes('Dear%20Dr%20Narotam'), 'email link ready for the referrer');
  check(fake.db.access_log.some((l) => l.action === 'send_report'), 'sending it is logged');
  await page.screenshot({ path: `${OUT}/p8-phone-03-letters.png`, fullPage: true });

  // Discharge
  await page.getByRole('button', { name: 'Complete or discharge' }).click();
  await page.getByRole('radio', { name: 'Discharged' }).click();
  await page.getByLabel(/^Outcome/).fill('Full range, pain-free stairs. Return-to-sport programme given.');
  await page.getByRole('button', { name: 'Mark as discharged' }).click();
  await page.getByText('No active plan. Earlier plans are below.').waitFor();
  await page.getByRole('button', { name: /Show earlier plans/ }).click();
  await page.getByRole('link', { name: 'Write discharge report' }).click();
  await page.getByLabel(/^Recommendations/).waitFor();
  check((await page.getByRole('radio', { name: 'Discharge report' }).getAttribute('aria-checked')) === 'true', 'an ended plan gets a discharge report');
  await page.getByLabel(/^Recommendations/).fill('Continue the home programme for six weeks.');
  await page.getByRole('button', { name: 'Create letter' }).click();
  await page.getByRole('heading', { name: 'Discharge report', level: 3 }).waitFor();
  check(fake.db.report_letters.length === 2 && fake.db.report_letters[1].snapshot.plan.outcome_summary.startsWith('Full range'), 'discharge letter includes the outcome');
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.locator('.plan').filter({ hasText: 'Discharge report' }).getByRole('button', { name: 'PDF' }).click()]);
  await dl3.saveAs(`${OUT}/p8-discharge.pdf`);
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  // ===== Desktop =====
  console.log('physio, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const pid2 = await newPatient(dsk.page, 'Naledi', 'Sithole', '072 000 0002');
  dsk.fake.db.treatment_plans.push({ id: 'p2', patient_id: pid2, condition: 'Mechanical low back pain', icd10_codes: ['M54.5'], goals: 'Sit through a work day', planned_sessions: 6,
    started_on: daysAgo(14), status: 'active', ended_on: null, outcome_summary: null, referrer_id: null, created_by: null, created_at: daysAgo(14), updated_at: daysAgo(14) });
  await dsk.page.goto(BASE + `#/patients/${pid2}/letters/new?plan=p2`);
  await dsk.page.getByLabel(/^Assessment findings/).fill('Reduced lumbar flexion, pain on sustained sitting.');
  await dsk.page.screenshot({ path: `${OUT}/p8-desktop-01-letter-editor.png`, fullPage: true });
  const dside = await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!dside, 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
