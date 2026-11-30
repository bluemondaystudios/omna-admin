// Physio phase 2 walkthrough: exercise library (starter list, pictures, retire) and home programmes (build, PDF, send, edit, stop).
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase7.cjs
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
  await page.getByLabel('Email', { exact: true }).fill(`${as}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('secret-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('6-digit code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor();
  return { ctx, page, fake, errors };
}

async function newPatient(page, first, last, phone) {
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name', { exact: true }).fill(first);
  await page.getByLabel('Surname', { exact: true }).fill(last);
  await page.getByLabel('Cellphone', { exact: true }).fill(phone);
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: `${first} ${last}` }).waitFor();
  return page.url().split('#/patients/')[1];
}

async function startVisit(page, reason) {
  await page.getByRole('button', { name: '+ Start visit' }).click();
  await page.getByLabel('Reason for the visit', { exact: true }).fill(reason);
  await page.getByRole('button', { name: 'Start visit', exact: true }).click();
  await page.getByText(reason).first().waitFor();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // ===== Physio, phone: the library =====
  console.log('physio, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  const picture = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 300 } });
  await page.goto(BASE + '#/more');
  await page.getByRole('link', { name: /Exercise library/ }).click();
  await page.getByRole('heading', { name: 'No exercises yet' }).waitFor();
  await page.getByRole('button', { name: 'Add the starter list' }).click();
  await page.getByText('Glute bridge').waitFor();
  check(fake.db.exercises.length === 27, 'starter list added (27 exercises)');

  await page.getByRole('button', { name: 'Exercise', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('glute BRIDGE');
  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByText('There is already an exercise with that name.').waitFor();
  check(true, 'duplicate names are refused');
  await page.getByLabel('Name', { exact: true }).fill('Single-leg bridge');
  await page.getByLabel('Body area', { exact: true }).selectOption('hip');
  await page.getByLabel(/^Instructions for the patient( \(optional\))?$/).fill('As a bridge, but with one foot lifted. Keep your hips level.');
  await page.getByLabel(/^Sets( \(optional\))?$/).fill('3');
  await page.getByLabel(/^Reps( \(optional\))?$/).fill('8');
  await page.getByLabel(/^How often( \(optional\))?$/).fill('Every second day');
  await page.locator('input[type=file]').setInputFiles({ name: 'bridge.png', mimeType: 'image/png', buffer: picture });
  await page.getByRole('img', { name: 'Exercise picture' }).waitFor();
  await page.screenshot({ path: `${OUT}/p7-phone-01-new-exercise.png` });
  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByText('Single-leg bridge').waitFor();
  const slb = fake.db.exercises.find((e) => e.name === 'Single-leg bridge');
  check(slb && slb.image_path === `${slb.id}.jpg` && fake.storage.has(`exercise-images/${slb.id}.jpg`), 'picture compressed and uploaded as {id}.jpg');

  await page.getByRole('button', { name: /^Walking/ }).click();
  await page.getByLabel(/In use/).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: /Show retired exercises \(1\)/ }).waitFor();
  check(fake.db.exercises.find((e) => e.name === 'Walking').active === false, 'an exercise can be retired, not deleted');
  await page.getByRole('button', { name: 'Knee', exact: true }).click();
  check((await page.locator('.list-row').count()) === 5, 'filter by body area');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByLabel('Search exercises', { exact: true }).fill('bridge');
  check((await page.locator('.list-row').count()) === 2, 'search finds both bridges');
  await page.getByLabel('Search exercises', { exact: true }).fill('');
  await page.screenshot({ path: `${OUT}/p7-phone-02-library.png`, fullPage: true });

  // ===== A patient's programme =====
  const pid = await newPatient(page, 'Thabo', 'Molefe', '072 000 0001');
  await page.goto(BASE + `#/patients/${pid}/clinical`);
  await page.getByRole('heading', { name: 'No exercise programme yet' }).waitFor();
  await page.getByRole('link', { name: '+ Programme' }).click();
  await page.getByLabel('Title', { exact: true }).waitFor();
  check((await page.getByLabel('Title', { exact: true }).inputValue()) === 'Home exercises', 'a sensible title to start with');
  await page.getByRole('button', { name: 'Save programme' }).click();
  await page.getByText('Add at least one exercise.').waitFor();
  check(true, 'a programme needs an exercise');

  const add = async (search, pickName) => {
    await page.getByRole('button', { name: 'Add exercise' }).click();
    await page.getByLabel('Search the library', { exact: true }).fill(search);
    if (pickName) await page.locator('.picker-list').getByRole('button', { name: new RegExp('^' + pickName) }).click();
    else await page.getByRole('button', { name: /as a one-off exercise/ }).click();
  };
  await add('glute', 'Glute bridge');
  await add('single', 'Single-leg bridge');
  await add('Stair practice');
  check((await page.locator('.programme-item').count()) === 3, 'three exercises added (two from the library, one one-off)');
  await page.getByLabel(/^Sets( \(optional\))?$/).nth(2).fill('2');
  await page.getByLabel(/^Reps( \(optional\))?$/).nth(2).fill('10');
  await page.getByLabel(/^Instructions( \(optional\))?$/).fill('Up with the good leg, down with the operated leg. Hold the rail.');
  await page.getByLabel(/^Note for this patient( \(optional\))?$/).first().fill('Squeeze at the top');
  await page.getByRole('button', { name: 'Move Stair practice up' }).click();
  await page.getByLabel(/^General advice( \(optional\))?$/).fill('Ice for 10 minutes after if sore.');
  await page.screenshot({ path: `${OUT}/p7-phone-03-programme-editor.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save programme' }).click();
  await page.getByRole('heading', { level: 3, name: 'Home exercises' }).waitFor();
  const items = fake.db.home_programme_items.slice().sort((a, b) => a.position - b.position);
  check(items.map((i) => i.name).join(',') === 'Glute bridge,Stair practice,Single-leg bridge', 'order kept as arranged');
  check(items[0].notes === 'Squeeze at the top' && items[1].sets === 2 && items[1].reps === 10 && items[2].image_path === `${slb.id}.jpg`, 'doses, notes and the picture are copied onto the programme');

  // PDF download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF', exact: true }).click()]);
  check(dl.suggestedFilename() === `Exercises-Thabo-Molefe-${today}.pdf`, 'PDF named for the patient and the day');
  const pdfPath = `${OUT}/p7-programme.pdf`;
  await dl.saveAs(pdfPath);
  const bytes = fs.readFileSync(pdfPath);
  check(bytes.slice(0, 5).toString() === '%PDF-' && bytes.length > 20000, 'a real PDF, with the picture in it');
  await page.getByText(/last sent/).waitFor();
  check(fake.db.access_log.some((l) => l.action === 'share_programme' && l.detail === 'Home exercises'), 'sending is in the access log');

  // "Send to patient" where the browser can't share files: download plus WhatsApp
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Send to patient' }).click()]);
  check(!!dl2, 'falls back to a download');
  const wa = await page.getByRole('link', { name: 'Open WhatsApp' }).getAttribute('href');
  check(wa.startsWith('https://wa.me/27720000001?text=Hi%20Thabo'), 'WhatsApp link to the patient, message ready');
  await page.screenshot({ path: `${OUT}/p7-phone-04-record-programme.png`, fullPage: true });

  // Edit, then stop
  await page.locator('.plan').getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Remove Single-leg bridge' }).click();
  await page.getByRole('button', { name: 'Save programme' }).click();
  await page.getByText('2 exercises', { exact: false }).waitFor();
  check(fake.db.home_programme_items.length === 2, 'edited: one exercise removed');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('button', { name: /Show earlier programmes \(1\)/ }).waitFor();
  check(fake.db.home_programmes[0].status === 'stopped', 'programme stopped, kept on the record');
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  // ===== Desktop =====
  console.log('physio, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  await dsk.page.goto(BASE + '#/exercises');
  await dsk.page.getByRole('button', { name: 'Add the starter list' }).click();
  await dsk.page.getByText('Glute bridge').waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p7-desktop-01-library.png` });
  const pid2 = await newPatient(dsk.page, 'Naledi', 'Sithole', '072 000 0002');
  await dsk.page.goto(BASE + `#/patients/${pid2}/programmes/new`);
  for (const n of ['Pelvic tilts', 'Bird dog', 'Knee to chest stretch']) {
    await dsk.page.getByRole('button', { name: 'Add exercise' }).click();
    await dsk.page.getByLabel('Search the library', { exact: true }).fill(n);
    await dsk.page.locator('.picker-list').getByRole('button', { name: new RegExp('^' + n) }).click();
  }
  await dsk.page.getByLabel('Title', { exact: true }).fill('Low back: phase 1');
  await dsk.page.screenshot({ path: `${OUT}/p7-desktop-02-programme-editor.png`, fullPage: true });
  await dsk.page.getByRole('button', { name: 'Save programme' }).click();
  await dsk.page.getByRole('heading', { name: 'Low back: phase 1' }).waitFor();
  await dsk.page.locator('.plan').first().scrollIntoViewIfNeeded();
  await dsk.page.screenshot({ path: `${OUT}/p7-desktop-03-record.png` });
  const dside = await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!dside, 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  // ===== Reception =====
  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check((await rec.page.getByRole('link', { name: /Exercise library/ }).count()) === 0, 'reception has no exercise library');
  await rec.page.goto(BASE + '#/exercises');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check(true, 'typing the address sends reception back to More');
  const r = rec.fake.handle({ method: 'POST', url: 'https://fake.supabase.co/rest/v1/rpc/save_programme', headers: {}, body: JSON.stringify({ p_id: null, p_patient_id: 'x', p_plan_id: null, p_title: 'x', p_notes: null, p_items: [{ name: 'x' }] }) });
  check(r.status >= 400, 'reception cannot make programmes');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
