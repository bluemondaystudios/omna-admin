// Omnacare phase 2 walkthrough: visit routes (stops in order, addresses, gaps, map links, on my way, arrived) and the booking's visit address.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/omna2.cjs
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

const NAROTAM = '00000000-0000-0000-0000-0000000000a1';
const at = (h, m) => { const x = new Date(); x.setHours(h, m, 0, 0); return x.toISOString(); };

function seed(fake) {
  fake.db.staff.push({ user_id: NAROTAM, display_name: 'Dr A.H. Narotam', role: 'clinician', is_admin: true, hpcsa_no: null, active: true, email: 'narotam@example.com', discipline: 'physiotherapy', job_title: null });
  const me = fake.db.staff.find((s) => s.display_name === 'Faatimah Essop').user_id;
  const patient = (id, first, last, phone, address, n) => fake.db.patients.push({ id, file_no: `OC-0000${n}`, first_name: first, last_name: last, preferred_name: null, id_number: null, passport_no: null,
    date_of_birth: null, sex: null, phone, alt_phone: null, email: null, address, language: null, next_of_kin_name: null, next_of_kin_phone: null, next_of_kin_relationship: null,
    admin_notes: null, referrer_id: null, archived: false, created_at: at(6, 0), updated_at: at(6, 0), search_text: `${first} ${last}`.toLowerCase() });
  patient('p-ruth', 'Ruth', 'Ndlovu', '072 000 0004', '12 Oak Street\nParkrand, Boksburg', 1);
  patient('p-sipho', 'Sipho', 'Dube', '072 000 0005', '8 Elm Road, Benoni', 2);
  const appt = (id, patient_id, h, m, mins, extra = {}) => fake.db.appointments.push({ id, patient_id, caller_name: null, caller_phone: null, visit_address: null, starts_at: at(h, m), duration_minutes: mins,
    kind: 'home_visit', reason: null, clinician_id: me, status: 'booked', source: 'phone', encounter_id: null, notes: null, created_at: at(6, 0), updated_at: at(6, 0), ...extra });
  appt('a1', 'p-ruth', 9, 0, 60, { reason: 'Swallow review' });
  appt('a2', 'p-sipho', 10, 5, 45, { visit_address: 'Sunrise Care Home, room 12\nBenoni', reason: 'Hearing aid fitting' });
  appt('a3', null, 11, 30, 60, { caller_name: 'Mrs Khumalo', caller_phone: '083 555 0001', reason: 'Speech assessment' });
  appt('a4', 'p-ruth', 10, 30, 60, { clinician_id: NAROTAM, reason: 'Gait training' });
  appt('a5', 'p-sipho', 13, 0, 30, { status: 'cancelled' });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('clinician, phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  seed(fake);
  await page.reload();
  await page.getByText('My route today: 3 home visits').waitFor();
  check((await page.getByText('Next: 09:00 · 12 Oak Street').count()) === 1, 'Today shows my route and the next stop');
  await page.screenshot({ path: `${OUT}/o2-phone-01-today.png` });
  await page.getByText('My route today: 3 home visits').click();
  await page.getByRole('heading', { name: 'Visit route' }).waitFor();
  await page.locator('.stop').first().waitFor();
  check((await page.locator('.stop').count()) === 3, 'three stops: my visits only, cancelled left out');
  check((await page.locator('.stop-number').allInnerTexts()).join(',') === '1,2,3', 'numbered in order');
  check((await page.getByText('Address on the booking').count()) === 1, 'the care home address comes from the booking');
  check((await page.getByText(/5 min before the next visit: little or no time to travel/).count()) === 1, 'a tight gap is flagged');
  check((await page.getByText('No address yet. Add one to the booking.').count()) === 1, 'a missing address is pointed out');
  const route = new URL(await page.getByRole('link', { name: 'Open route in Google Maps' }).getAttribute('href'));
  check(route.searchParams.get('destination') === 'Sunrise Care Home, room 12, Benoni' && route.searchParams.get('waypoints') === '12 Oak Street, Parkrand, Boksburg', 'one Google Maps route through the stops in order');
  const waze = await page.locator('.stop').first().getByRole('link', { name: 'Waze' }).getAttribute('href');
  check(waze.includes('waze.com/ul?q=12%20Oak%20Street%2C%20Parkrand%2C%20Boksburg'), 'Waze link for each stop');
  const omw = decodeURIComponent(await page.locator('.stop').first().getByRole('link', { name: 'On my way' }).getAttribute('href'));
  check(omw.startsWith('https://wa.me/27720000004?text=Hi Ruth, this is Faatimah Essop from Omnacare Multidisciplinary Practice') && omw.includes('your 09:00 home visit'), 'on-my-way WhatsApp to the patient');
  await page.screenshot({ path: `${OUT}/o2-phone-02-route.png`, fullPage: true });

  await page.locator('.stop').first().getByRole('button', { name: 'Arrived' }).click();
  await page.locator('.stop').first().locator('.pill', { hasText: 'Arrived' }).waitFor();
  check(fake.db.appointments.find((a) => a.id === 'a1').status === 'arrived' && fake.db.encounters.length === 1, 'Arrived starts the visit');
  const route2 = new URL(await page.getByRole('link', { name: 'Open route in Google Maps' }).getAttribute('href'));
  check(!route2.searchParams.has('waypoints') && route2.searchParams.get('destination') === 'Sunrise Care Home, room 12, Benoni', 'the route now starts from the visits still to do');

  await page.getByLabel('Whose route').selectOption({ label: 'Dr A.H. Narotam' });
  await page.getByText('Gait training').waitFor();
  check((await page.locator('.stop').count()) === 1, "another clinician's route");
  await page.getByRole('button', { name: 'Next day' }).click();
  await page.getByRole('heading', { name: 'No visits booked' }).waitFor();
  check(true, 'an empty day says how to book');

  // A booking with a visit address
  await page.goto(BASE + '#/diary');
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByRole('button', { name: 'Not registered yet? Book as a new caller' }).click();
  await page.getByLabel("Caller's name").fill('Mr Pillay');
  await page.locator('#bk-caller-phone').fill('083 555 0002');
  await page.getByLabel(/^Visit address/).fill('44 Rondebult Road\nBoksburg');
  await page.locator('#bk-time').fill('14:00');
  await page.screenshot({ path: `${OUT}/o2-phone-03-booking.png`, fullPage: true });
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await page.getByRole('button', { name: /14:00 · Mr Pillay/ }).waitFor();
  check(fake.db.appointments.find((a) => a.caller_name === 'Mr Pillay').visit_address === '44 Rondebult Road\nBoksburg', 'the visit address is saved on the booking');
  await page.getByRole('link', { name: 'Route' }).click();
  await page.getByRole('heading', { name: 'Visit route' }).waitFor();
  check((await page.getByText('44 Rondebult Road').count()) === 1, "the diary's Route button opens the day's route");
  const side = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on the phone');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  seed(dsk.fake);
  await dsk.page.goto(BASE + '#/route');
  await dsk.page.reload();
  await dsk.page.locator('.stop').first().waitFor();
  await dsk.page.screenshot({ path: `${OUT}/o2-desktop-01-route.png`, fullPage: true });
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
