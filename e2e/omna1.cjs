// Omnacare phase 1 walkthrough: team view (who's involved, plans by discipline, open actions), case conferences and My actions.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/omna1.cjs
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

function seed(fake, pid) {
  fake.db.staff.push({ user_id: NAROTAM, display_name: 'Dr A.H. Narotam', role: 'clinician', is_admin: true, hpcsa_no: null, active: true, email: 'narotam@example.com', discipline: 'physiotherapy', job_title: 'Medical Doctor & Physiotherapist' });
  const me = fake.db.staff.find((s) => s.display_name === 'Faatimah Essop').user_id;
  const plan = (id, by, discipline, condition, goals) => fake.db.treatment_plans.push({ id, patient_id: pid, condition, icd10_codes: [], goals, planned_sessions: 12, started_on: daysAgo(21),
    status: 'active', ended_on: null, outcome_summary: null, referrer_id: null, discipline, created_by: by, created_at: daysAgo(21), updated_at: daysAgo(21) });
  plan('pl-pt', NAROTAM, 'physiotherapy', 'Left hemiplegia after stroke', 'Walk 50 m with a frame\nStairs with one rail');
  plan('pl-st', me, 'speech_audiology', 'Dysphagia after stroke', 'Safe soft diet\nThin fluids without coughing');
  const m = (plan_id, label, scale_max, unit, vals) => vals.forEach(([n, v]) => fake.db.outcome_measures.push({ id: crypto.randomUUID(), patient_id: pid, plan_id, measured_on: daysAgo(n),
    kind: 'function', label, side: null, value: v, scale_max, unit, notes: null, recorded_by: 'x', created_at: daysAgo(n) + 'T09:00:00Z' }));
  m('pl-pt', 'Berg', 56, '/56', [[21, 30], [7, 42]]);
  m('pl-st', 'FOIS', 7, '/7', [[21, 3], [7, 5]]);
  fake.db.clinical_notes.push({ id: crypto.randomUUID(), patient_id: pid, encounter_id: null, amends_note_id: null, body: 'Gait: walking 20 m with frame, needs supervision.', icd10_codes: [],
    author: NAROTAM, created_at: daysAgo(7) + 'T10:00:00Z', updated_at: daysAgo(7) + 'T10:00:00Z', signed_at: daysAgo(7) + 'T10:05:00Z' });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('clinical director, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const pid = await newPatient(page, 'Ruth', 'Ndlovu', '072 000 0004');
  seed(fake, pid);
  await page.goto(BASE + `#/patients/${pid}/clinical`);
  await page.reload();
  await page.getByRole('link', { name: /Team view/ }).click();
  await page.getByRole('heading', { name: 'Plans by discipline' }).waitFor();
  check((await page.getByText('Physiotherapy · 1 note · 1 plan').count()) === 1, 'who\'s involved: Dr Narotam with his discipline and work');
  check((await page.locator('.team-col-head').allInnerTexts()).join('|') === 'Physiotherapy|Speech therapy & audiology', 'plans side by side, by discipline');
  check((await page.getByText('30/56 → 42/56, improved by 12').count()) === 1 && (await page.getByText('3/7 → 5/7, improved by 2').count()) === 1, 'each plan shows its latest scores');
  check((await page.getByText('Open actions (0)').count()) === 1, 'no actions yet');
  await page.screenshot({ path: `${OUT}/o1-phone-01-team.png`, fullPage: true });

  // A case conference
  await page.getByRole('link', { name: 'Case conference' }).click();
  await page.getByLabel('Discussion').waitFor();
  check(await page.getByRole('checkbox', { name: /Faatimah Essop/ }).isChecked(), 'I\'m ticked as present');
  await page.getByRole('button', { name: 'Finalise' }).click();
  await page.getByText('Write what was discussed before finalising.').waitFor();
  check(true, 'finalising needs the discussion');
  await page.getByRole('checkbox', { name: /Dr A.H. Narotam/ }).check();
  await page.getByLabel(/^Others present/).fill('Mrs Ndlovu (daughter)');
  await page.getByLabel('Discussion').fill('PT: Berg up to 42, walking 20 m with frame. ST: managing soft diet, coughing on thin fluids.\nDaughter keen for discharge home by mid-January.');
  await page.getByLabel(/^Decisions/).fill('Continue both plans for 4 weeks. Review discharge at next meeting.');
  await page.getByLabel('Action 1').fill('Trial mildly thick fluids at home');
  await page.getByLabel(/^Who/).first().selectOption({ label: 'Faatimah Essop' });
  check((await page.getByLabel(/^Discipline/).first().inputValue()) === 'speech_audiology', 'choosing who fills in their discipline');
  await page.getByLabel(/^Due/).first().fill(daysAgo(-7));
  await page.getByRole('button', { name: 'Add an action' }).click();
  await page.getByLabel('Action 2').fill('Stair practice with one rail');
  await page.getByLabel(/^Who/).nth(1).selectOption({ label: 'Dr A.H. Narotam' });
  await page.getByLabel(/^Due/).nth(1).fill(daysAgo(1));
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText(/Draft saved/).waitFor();
  check(fake.db.case_conferences.length === 1 && !fake.db.case_conferences[0].finalised_at && fake.db.case_actions.length === 2, 'draft saved with two actions');
  await page.screenshot({ path: `${OUT}/o1-phone-02-conference.png`, fullPage: true });
  await page.getByRole('button', { name: 'Finalise' }).click();
  await page.getByText('Open actions (2)').waitFor();
  check(!!fake.db.case_conferences[0].finalised_at, 'finalised');
  check((await page.getByText('overdue').count()) === 1, 'the overdue action is marked');

  // Today shows my actions
  await page.goto(BASE + '#/');
  await page.getByRole('heading', { name: 'My actions (1)' }).waitFor();
  check((await page.getByText('Trial mildly thick fluids at home').count()) === 1, 'Today lists the action given to me');
  check(fake.db.access_log.some((l) => l.action === 'view_actions'), 'looking at my actions is logged');
  await page.screenshot({ path: `${OUT}/o1-phone-03-today.png` });
  await page.getByText('Trial mildly thick fluids at home').click();
  await page.getByRole('heading', { name: 'Plans by discipline' }).waitFor();
  await page.getByRole('checkbox', { name: 'Done: Trial mildly thick fluids at home' }).check();
  await page.getByText('Open actions (1)').waitFor();
  check(!!fake.db.case_actions.find((a) => a.description.startsWith('Trial')).done_at, 'ticked off');

  // The finalised record
  await page.locator('.list-row').filter({ hasText: /action/ }).first().click();
  await page.getByRole('heading', { name: 'Case conference' }).waitFor();
  await page.getByText('Dr A.H. Narotam, Faatimah Essop; Mrs Ndlovu (daughter)').waitFor();
  check((await page.getByText('Dr A.H. Narotam, Faatimah Essop; Mrs Ndlovu (daughter)').count()) === 1, 'who was present');
  check(await page.getByRole('checkbox', { name: 'Done: Trial mildly thick fluids at home' }).isChecked(), 'the done action is ticked here too');
  check((await page.getByRole('button', { name: 'Finalise' }).count()) === 0, 'a finalised conference can\'t be edited');
  await page.screenshot({ path: `${OUT}/o1-phone-04-finalised.png`, fullPage: true });
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const pid2 = await newPatient(dsk.page, 'Ruth', 'Ndlovu', '072 000 0004');
  seed(dsk.fake, pid2);
  await dsk.page.goto(BASE + `#/patients/${pid2}/team`);
  await dsk.page.getByRole('heading', { name: 'Plans by discipline' }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/o1-desktop-01-team.png`, fullPage: true });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  console.log('reception');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  const pid3 = await newPatient(rec.page, 'Sipho', 'Dube', '072 000 0005');
  await rec.page.goto(BASE + `#/patients/${pid3}/team`);
  await rec.page.getByRole('heading', { name: 'Sipho Dube' }).waitFor();
  check(!rec.page.url().includes('/team'), 'reception is sent back to the patient');
  check((await rec.page.getByRole('heading', { name: /My actions/ }).count()) === 0, 'reception has no actions card');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
