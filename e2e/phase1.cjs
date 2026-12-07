// Phase 1 walkthrough: patients, medical aid, documents, settings and staff, as the doctor and as reception.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase1.cjs
// Playwright is pre-installed globally in the dev container; it isn't a project dependency.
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

async function noSideScroll(page, where) {
  const s = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!s, `no sideways scrolling on ${where}`);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Doctor on a phone =====
  console.log('doctor, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/p1-phone-01-today-empty.png` });

  await page.getByRole('link', { name: 'New patient' }).first().click();
  await page.getByRole('heading', { name: 'New patient' }).waitFor();
  await page.getByRole('button', { name: 'Save patient' }).click();
  check(await page.getByText('Enter the first name').isVisible(), 'empty form explains what is missing');
  await page.getByLabel('First name').fill('Thandiwe');
  await page.getByLabel('Surname').fill('Mokoena');
  await page.getByLabel('Preferred name').fill('Thandi');
  await page.getByLabel('SA ID number').fill('8001010009082');
  await page.getByLabel('Passport number').focus();
  check((await page.getByLabel('Date of birth').inputValue()) === '1980-01-01', 'ID number fills in date of birth');
  check((await page.getByLabel('Sex').inputValue()) === 'female', 'ID number fills in sex');
  await page.getByLabel('Cellphone').fill('082 000 0001');
  await page.locator('#p-nok').fill('Sipho Mokoena');
  await page.getByLabel('Relationship').fill('Husband');
  await page.screenshot({ path: `${OUT}/p1-phone-02-new-patient.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: 'Thandiwe (Thandi) Mokoena' }).waitFor();
  check(await page.getByText(/OC-00001 · \d+ yrs · Female/).isVisible(), 'patient gets file number OC-00001');
  check(await page.getByText('Cash patient').isVisible(), 'no medical aid shows as a cash patient');

  // Medical aid
  await page.getByRole('button', { name: '+ Add' }).first().click();
  await page.getByLabel('Medical aid', { exact: true }).selectOption({ label: 'Discovery Health' });
  await page.getByLabel('Membership number').fill('123456789');
  await page.getByLabel('Dependant code').fill('00');
  await page.getByLabel('Plan or option').fill('Classic Saver');
  await page.getByRole('button', { name: 'Save medical aid' }).click();
  await page.getByText('Discovery Health · Classic Saver').waitFor();
  check(true, 'medical aid added');

  // Document: a photo of the medical aid card
  await page.locator('section', { has: page.getByRole('heading', { name: 'Documents' }) }).getByRole('button', { name: '+ Add' }).click();
  await page.getByTestId('file-picker').setInputFiles('src/assets/logo.png');
  await page.getByText('Photo ready: logo.png').waitFor();
  await page.getByLabel('Description').fill('Discovery card (front)');
  await page.getByRole('button', { name: 'Save document' }).click();
  await page.getByRole('button', { name: /Discovery card \(front\)/ }).waitFor();
  check(fake.storage.size === 1 && [...fake.storage.values()][0].contentType === 'image/jpeg', 'photo compressed to JPEG and uploaded');
  await page.screenshot({ path: `${OUT}/p1-phone-03-patient.png`, fullPage: true });
  await page.getByRole('button', { name: /Discovery card \(front\)/ }).click();
  await page.getByAltText('Discovery card (front)').waitFor();
  await page.waitForFunction(() => { const i = document.querySelector('.doc-image'); return i && i.complete && i.naturalWidth > 0; });
  check(fake.db.access_log.some((l) => l.action === 'open_document'), 'opening the document is logged');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/p1-phone-04-document.png` });
  await page.getByRole('button', { name: 'Close' }).last().click();

  // Second patient, then a duplicate ID number
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill('Sipho');
  await page.getByLabel('Surname').fill('Dlamini');
  await page.getByLabel('Cellphone').fill('+27 83 555 1234');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: 'Sipho Dlamini' }).waitFor();
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill('Duplicate');
  await page.getByLabel('Surname').fill('Person');
  await page.getByLabel('SA ID number').fill('8001010009082');
  await page.getByLabel('Cellphone').fill('082 111 1111');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByText('Another patient already has this ID number').waitFor();
  check(true, 'duplicate ID number explained in plain language');
  await page.getByLabel('SA ID number').fill('8001010009083');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByText("That isn't a valid SA ID number").waitFor();
  check(true, 'invalid ID number (wrong check digit) refused');

  // Search
  await page.getByRole('link', { name: 'Patients' }).first().click();
  await page.getByLabel('Search patients').fill('thandi');
  await page.getByRole('link', { name: /Thandiwe \(Thandi\) Mokoena/ }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('ul.list .list-row').length === 1);
  check(true, 'search by name finds one patient');
  await page.getByLabel('Search patients').fill('083 555');
  await page.getByRole('link', { name: /Sipho Dlamini/ }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('ul.list .list-row').length === 1);
  check(true, 'search by phone digits (typed as +27 83 555 1234) finds the patient');
  await page.getByLabel('Search patients').fill('');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/p1-phone-05-patients.png` });
  await noSideScroll(page, 'patients');

  // Settings: VAT needs a number; prefix locked
  await page.goto(BASE + '#/settings');
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  check(await page.getByLabel('File number prefix').isDisabled(), 'file number prefix locked once patients exist');
  await page.getByLabel('The practice is VAT-registered').check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByText('must show its VAT number').waitFor();
  await page.getByLabel('VAT number').fill('4123456789');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByText('Settings saved.').waitFor();
  check(fake.db.practice_settings[0].vat_registered && fake.db.practice_settings[0].vat_no === '4123456789', 'VAT turned on with a number');
  await page.getByLabel('The practice is VAT-registered').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByText('Settings saved.').waitFor();
  await page.screenshot({ path: `${OUT}/p1-phone-06-settings.png`, fullPage: true });

  // Staff
  await page.goto(BASE + '#/staff');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByLabel('Login email').fill('nobody@example.com');
  await page.getByLabel('Name as shown in the app').fill('Nobody');
  await page.getByRole('button', { name: 'Give access' }).click();
  await page.getByText("There's no login for nobody@example.com").waitFor();
  await page.getByLabel('Login email').fill('sister@example.com');
  await page.getByLabel('Name as shown in the app').fill('Sr N. Dube');
  await page.getByText('Clinician (therapist, doctor or nurse)').click();
  await page.getByRole('button', { name: 'Give access' }).click();
  await page.getByRole('button', { name: /Sr N\. Dube/ }).waitFor();
  check(true, 'admin gives a nurse access by email');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/p1-phone-07-staff.png` });
  await page.getByRole('button', { name: /Faatimah Essop/ }).click();
  check(await page.getByText("You can't change your own access").isVisible(), 'own access is locked in the staff screen');
  await page.keyboard.press('Escape');

  await page.goto(BASE + '#/');
  await page.getByRole('link', { name: /Sipho Dlamini/ }).waitFor();
  await page.screenshot({ path: `${OUT}/p1-phone-08-today.png` });
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  // ===== Doctor on a laptop: patient file =====
  console.log('doctor, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  await dsk.page.goto(BASE + '#/patients/new');
  await dsk.page.getByLabel('First name').fill('Lerato');
  await dsk.page.getByLabel('Surname').fill('Nkosi');
  await dsk.page.getByLabel('SA ID number').fill('1503125800088');
  await dsk.page.getByLabel('Cellphone').fill('071 222 3333');
  await dsk.page.getByRole('button', { name: 'Save patient' }).click();
  await dsk.page.getByRole('heading', { name: 'Lerato Nkosi' }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p1-desktop-01-patient.png`, fullPage: true });
  await dsk.page.goto(BASE + '#/patients');
  await dsk.page.getByRole('link', { name: /Lerato Nkosi/ }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p1-desktop-02-patients.png` });
  await dsk.page.goto(BASE + '#/settings');
  await dsk.page.getByRole('heading', { name: 'Settings' }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p1-desktop-03-settings.png` });
  await noSideScroll(dsk.page, 'desktop settings');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  // ===== Reception =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  await rec.page.goto(BASE + '#/settings');
  await rec.page.getByText('Only an admin can change these').waitFor();
  check((await rec.page.getByRole('button', { name: 'Save settings' }).count()) === 0, 'reception sees settings read-only');
  await rec.page.goto(BASE + '#/staff');
  await rec.page.getByText('Only an admin can add staff').waitFor();
  check((await rec.page.getByRole('button', { name: 'Add' }).count()) === 0, 'reception cannot add staff');
  await rec.page.goto(BASE + '#/patients/new');
  await rec.page.getByLabel('First name').fill('Ayanda');
  await rec.page.getByLabel('Surname').fill('Zulu');
  await rec.page.getByLabel('Cellphone').fill('060 000 0000');
  await rec.page.getByRole('button', { name: 'Save patient' }).click();
  await rec.page.getByRole('heading', { name: 'Ayanda Zulu' }).waitFor();
  check((await rec.page.getByRole('heading', { name: 'Clinical record' }).count()) === 0, 'reception does not see the clinical record section');
  await rec.page.locator('section', { has: rec.page.getByRole('heading', { name: 'Documents' }) }).getByRole('button', { name: '+ Add' }).click();
  const options = await rec.page.getByLabel('What is it?').locator('option').allTextContents();
  check(options.join(',') === 'ID or passport,Medical aid card,Consent form,Authorisation letter,Medical aid application,Other (admin)', 'reception can only add administrative documents');
  await rec.page.waitForTimeout(300);
  await rec.page.screenshot({ path: `${OUT}/p1-phone-09-reception-upload.png` });
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
