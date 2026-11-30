// Omnacare phase 0 walkthrough: the brand, disciplines on staff, plans and notes, and discipline-aware letters.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/omna0.cjs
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

  // Sign-in screen, as the team will first see it
  const signIn = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  const sp = await signIn.newPage();
  await sp.goto(BASE + '#/sign-in');
  await sp.getByText('Rehabilitation at home · Patient records').waitFor();
  await sp.screenshot({ path: `${OUT}/o0-phone-01-sign-in.png` });
  check(true, 'sign-in says Omnacare, rehabilitation at home');
  await signIn.close();

  console.log('admin clinician, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/o0-phone-02-today.png` });

  // Staff: an OT with her discipline and title
  fake.handle; // (logins come from the fake: sister@example.com has a login but isn't staff yet)
  await page.goto(BASE + '#/staff');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('Login email').fill('sister@example.com');
  await page.getByLabel('Name as shown in the app').fill('Thandeka Mahlangu');
  await page.getByRole('radio', { name: /Clinician/ }).click().catch(async () => { await page.getByLabel(/Clinician/).check(); });
  await page.getByLabel('Discipline', { exact: true }).selectOption('occupational_therapy');
  check((await page.getByText('Leave empty for “Occupational Therapist”').count()) === 1, 'the letter title defaults from the discipline');
  await page.screenshot({ path: `${OUT}/o0-phone-03-add-staff.png` });
  await page.getByRole('button', { name: 'Give access' }).click();
  await page.getByText('Occupational therapy · Clinician').waitFor();
  check(fake.db.staff.find((s) => s.display_name === 'Thandeka Mahlangu').discipline === 'occupational_therapy', 'saved with her discipline');
  await page.getByRole('button', { name: /Faatimah Essop/ }).click();
  await page.getByLabel(/^Title on letters/).fill('Speech Therapist & Audiologist');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Speech therapy & audiology · Clinician · Admin').waitFor();
  check(true, 'each person shows their discipline on the staff list');

  // A plan takes my discipline; a signed note shows it
  const pid = await newPatient(page, 'Ruth', 'Ndlovu', '072 000 0004');
  await page.goto(BASE + `#/patients/${pid}/clinical`);
  await page.getByRole('button', { name: '+ Plan' }).click();
  check((await page.getByLabel(/^Discipline/).inputValue()) === 'speech_audiology', 'a new plan starts with my discipline');
  await page.getByLabel('Condition').fill('Dysphagia after stroke');
  await page.getByLabel(/^Goals/).fill('Safe soft diet\nSwallow own saliva without coughing');
  await page.getByRole('button', { name: 'Start plan' }).click();
  await page.getByText('Speech therapy & audiology · by Faatimah Essop').waitFor();
  check(fake.db.treatment_plans[0].discipline === 'speech_audiology', 'the plan records its discipline');
  await page.getByRole('link', { name: 'Note' }).click();
  await page.getByRole('textbox').first().fill('Bedside swallow assessment. Coughing on thin fluids; safe on mildly thick fluids.');
  await page.getByRole('button', { name: /^Sign/ }).click();
  await page.getByText(/Signed by Faatimah Essop · Speech therapy & audiology/).waitFor();
  check(true, 'notes show who wrote them and in which discipline');
  await page.screenshot({ path: `${OUT}/o0-phone-04-clinical-record.png`, fullPage: true });

  // A letter signs with the title and names the service
  await page.getByRole('link', { name: 'Write report' }).click();
  await page.getByLabel(/^Progress/).fill('Now managing a soft diet with mildly thick fluids.');
  await page.getByRole('button', { name: 'Create letter' }).click();
  await page.getByRole('heading', { name: 'Progress report', level: 3 }).waitFor();
  const snap = fake.db.report_letters[0].snapshot;
  check(snap.author.job_title === 'Speech Therapist & Audiologist' && snap.plan.discipline === 'speech_audiology', 'the letter keeps the title and discipline');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
  await dl.saveAs(`${OUT}/o0-letter.pdf`);
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  await dsk.page.screenshot({ path: `${OUT}/o0-desktop-01-today.png` });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
