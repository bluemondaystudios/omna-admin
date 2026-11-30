// Physio phase 1 walkthrough: treatment plans (start, edit, complete, reopen) and outcome scores with charts.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase6.cjs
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

/** Earlier sessions, as if the team had been using the app for a few weeks */
function seedHistory(fake, pid, planId) {
  const dates = [21, 14, 7].map(daysAgo);
  const scores = [[7, 85, 31], [5, 98, 38], [4, 106, 44]];
  dates.forEach((date, i) => {
    fake.db.encounters.push({ id: crypto.randomUUID(), patient_id: pid, seen_at: `${date}T09:00:00Z`, kind: i === 1 ? 'home_visit' : 'in_person', reason: 'Knee rehab', clinician_id: null, created_at: `${date}T09:00:00Z`, updated_at: `${date}T09:00:00Z` });
    const [pain, flex, lefs] = scores[i];
    const base = { patient_id: pid, plan_id: planId, measured_on: date, side: null, notes: null, recorded_by: '00000000-0000-0000-0000-00000000000d', created_at: `${date}T09:30:00Z` };
    fake.db.outcome_measures.push(
      { ...base, id: crypto.randomUUID(), kind: 'pain', label: 'Pain', value: pain, scale_max: 10, unit: '/10' },
      { ...base, id: crypto.randomUUID(), kind: 'rom', label: 'Knee flexion', side: 'right', value: flex, scale_max: null, unit: '°' },
      { ...base, id: crypto.randomUUID(), kind: 'function', label: 'LEFS', value: lefs, scale_max: 80, unit: '/80' },
    );
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Physio, phone =====
  console.log('physio, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const pid = await newPatient(page, 'Thabo', 'Molefe', '072 000 0001');
  await startVisit(page, 'Knee rehab after ACL surgery');
  await page.getByRole('link', { name: /Open clinical record/ }).click();
  await page.getByRole('heading', { name: 'No treatment plan yet' }).waitFor();
  check((await page.getByRole('heading', { name: 'No scores yet' }).count()) === 1, 'empty states explain how to start');

  // Start a plan
  await page.getByRole('button', { name: '+ Plan' }).click();
  await page.getByRole('button', { name: 'Start plan' }).click();
  await page.getByText('Say what condition is being treated.').waitFor();
  check(true, 'a plan needs a condition');
  await page.getByLabel('Condition').fill('Right knee: ACL reconstruction, week 6');
  await page.getByLabel('Goals').fill('Walk stairs without pain\nBack to 5-a-side by March');
  await page.getByLabel('Planned sessions').fill('10');
  await page.getByLabel('Started').fill(daysAgo(28));
  await page.screenshot({ path: `${OUT}/p6-phone-01-new-plan.png` });
  await page.getByRole('button', { name: 'Start plan' }).click();
  await page.getByRole('heading', { name: 'Right knee: ACL reconstruction, week 6' }).waitFor();
  check(fake.db.treatment_plans.length === 1 && fake.db.treatment_plans[0].planned_sessions === 10 && fake.db.treatment_plans[0].started_on === daysAgo(28), 'plan saved with sessions and start date');
  check((await page.getByText('Session 1 of 10').count()) === 1, 'sessions done are counted from visits (today\'s visit)');

  // A few weeks of earlier sessions
  seedHistory(fake, pid, fake.db.treatment_plans[0].id);
  await page.reload();
  await page.getByText('Session 4 of 10').waitFor();
  check(true, 'earlier visits count towards the plan');
  check((await page.getByRole('figure').count()) === 3, 'one chart per measure: pain, LEFS, knee flexion');

  // Today's scores; the form starts with last time's movements
  await page.getByRole('button', { name: '+ Add scores' }).click();
  await page.getByRole('button', { name: 'Save scores' }).click();
  await page.getByText('Enter at least one score.').waitFor();
  check(true, 'saving an empty scores form says what to do');
  check((await page.getByLabel('Movement 1', { exact: true }).inputValue()) === 'Knee flexion' && (await page.getByLabel('Side 1', { exact: true }).inputValue()) === 'right', 'last session\'s movement is ready to fill in');
  await page.getByRole('radio', { name: '3', exact: true }).click();
  await page.getByLabel('Degrees 1', { exact: true }).fill('118');
  await page.getByLabel('Add a functional score').selectOption('LEFS');
  await page.getByRole('textbox', { name: /^LEFS/ }).fill('95');
  await page.getByRole('button', { name: 'Save scores' }).click();
  await page.getByText('LEFS: enter a number from 0 to 80.').waitFor();
  check(true, 'a score outside its scale is refused with the range');
  await page.getByRole('textbox', { name: /^LEFS/ }).fill('51');
  await page.screenshot({ path: `${OUT}/p6-phone-02-add-scores.png` });
  await page.getByRole('button', { name: 'Save scores' }).click();
  await page.getByText('7/10 → 3/10, improved by 4').waitFor();
  check(fake.db.outcome_measures.filter((m) => m.measured_on === today).length === 3 && fake.db.outcome_measures.every((m) => m.plan_id), 'three scores saved, linked to the active plan');
  check((await page.getByText('85° → 118°, improved by 33°').count()) === 1, 'range of motion change in degrees');
  check((await page.getByText('31/80 → 51/80, improved by 20').count()) === 1, 'LEFS change, higher is better');

  // Hover / touch shows the value and date
  const svg = page.getByRole('img', { name: /^Pain/ });
  await svg.scrollIntoViewIfNeeded();
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + 40, box.y + box.height / 2);
  await page.locator('.chart-tip').first().waitFor();
  check((await page.locator('.chart-tip').first().innerText()).includes('7/10'), 'hovering the first point shows its score');
  await page.screenshot({ path: `${OUT}/p6-phone-03-progress.png`, fullPage: true });
  await page.mouse.move(0, 0);

  // Table view, and removing a mistyped score from today
  await page.getByText(/All scores as a table/).click();
  check((await page.locator('.scores-table tbody tr').count()) === 12, 'the table lists every score');
  check((await page.getByRole('button', { name: 'Remove' }).count()) === 3, 'only today\'s scores can be removed');
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.scores-table tbody tr').length === 11);
  check(fake.db.outcome_measures.length === 11, 'a mistyped score removed');

  // Edit, complete, reopen
  await page.locator('.plan').getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Planned sessions').fill('12');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByText('Session 4 of 12').waitFor();
  check(true, 'plan edited');
  await page.getByRole('button', { name: 'Complete or discharge' }).click();
  await page.getByLabel('Outcome').fill('Full range, pain-free stairs. Return-to-sport programme given.');
  await page.screenshot({ path: `${OUT}/p6-phone-04-end-plan.png` });
  await page.getByRole('button', { name: 'Mark as completed' }).click();
  await page.getByText('No active plan. Earlier plans are below.').waitFor();
  check(fake.db.treatment_plans[0].status === 'completed' && fake.db.treatment_plans[0].ended_on === today, 'plan completed today');
  await page.getByRole('button', { name: /Show earlier plans/ }).click();
  check((await page.getByText('Full range, pain-free stairs.', { exact: false }).count()) === 1, 'the outcome is shown on the ended plan');
  check((await page.locator('.plan').getByRole('button', { name: 'Edit', exact: true }).count()) === 0, 'an ended plan cannot be edited');
  await page.getByRole('button', { name: 'Reopen' }).click();
  await page.getByRole('button', { name: 'Complete or discharge' }).waitFor();
  check(fake.db.treatment_plans[0].status === 'active' && fake.db.treatment_plans[0].ended_on === null, 'a plan can be reopened');
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  // ===== Desktop =====
  console.log('physio, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const pid2 = await newPatient(dsk.page, 'Naledi', 'Sithole', '072 000 0002');
  await startVisit(dsk.page, 'Low back pain');
  const planId = crypto.randomUUID();
  dsk.fake.db.treatment_plans.push({ id: planId, patient_id: pid2, condition: 'Mechanical low back pain', icd10_codes: ['M54.5'], goals: 'Sit through a work day\nBack to gym', planned_sessions: 6, started_on: daysAgo(21), status: 'active', ended_on: null, outcome_summary: null, created_by: null, created_at: daysAgo(21) + 'T09:00:00Z', updated_at: daysAgo(21) + 'T09:00:00Z' });
  [[21, 8, 46, 40], [14, 6, 38, 52], [7, 4, 30, 61], [0, 2, 22, 70]].forEach(([n, pain, odi, flex]) => {
    const base = { patient_id: pid2, plan_id: planId, measured_on: daysAgo(n), side: null, notes: null, recorded_by: 'x', created_at: daysAgo(n) + 'T09:30:00Z' };
    dsk.fake.db.outcome_measures.push(
      { ...base, id: crypto.randomUUID(), kind: 'pain', label: 'Pain', value: pain, scale_max: 10, unit: '/10' },
      { ...base, id: crypto.randomUUID(), kind: 'function', label: 'ODI', value: odi, scale_max: 100, unit: '%' },
      { ...base, id: crypto.randomUUID(), kind: 'rom', label: 'Lumbar flexion', value: flex, scale_max: null, unit: '°' },
    );
  });
  await dsk.page.getByRole('link', { name: /Open clinical record/ }).click();
  await dsk.page.getByText('46% → 22%, improved by 24%').waitFor();
  check(true, 'ODI change shown, lower is better');
  await dsk.page.screenshot({ path: `${OUT}/p6-desktop-01-progress.png`, fullPage: true });
  const dside = await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!dside, 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  // ===== Reception: no plans or scores =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  const pid3 = await newPatient(rec.page, 'Ayanda', 'Zulu', '060 000 0000');
  await rec.page.goto(BASE + `#/patients/${pid3}/clinical`);
  await rec.page.getByRole('heading', { name: 'Ayanda Zulu' }).waitFor();
  check((await rec.page.getByText('Treatment plan').count()) === 0, 'reception never sees treatment plans');
  const r = rec.fake.handle({ method: 'POST', url: 'https://fake.supabase.co/rest/v1/rpc/add_measures', headers: {}, body: JSON.stringify({ p_patient_id: pid3, p_plan_id: null, p_measured_on: today, p_measures: [{ kind: 'pain', label: 'Pain', value: 1, scale_max: 10, unit: '/10' }] }) });
  check(r.status >= 400, 'reception cannot record scores');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
