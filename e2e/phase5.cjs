// Phase 5 walkthrough: the appointments diary. Booking, clash warning, check-in (starts the visit),
// registering a caller who booked, no-show/cancel/delete, week view, reminders and diary hours.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase5.cjs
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
const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
const tomorrow = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
function check(cond, msg) {
  if (!cond) throw new Error('CHECK FAILED: ' + msg);
  console.log('  ok  ' + msg);
}

async function open(browser, as, viewport, fake) {
  if (fake) fake.setUser(as);
  fake = fake ?? createFakeSupabase({ today, as, accounting: true });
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

async function book(page, { time, reason, date }) {
  if (date) await page.getByLabel('Date', { exact: true }).fill(date);
  await page.getByLabel('Time').fill(time);
  if (reason) await page.getByLabel(/^Reason/).fill(reason);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('reception, phone');
  const { ctx, page, fake, errors } = await open(browser, 'reception', { width: 390, height: 844 });
  check(await page.getByText('Nothing booked today.').isVisible(), 'Today says nothing is booked');

  // A registered patient books from their file
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill('Thandi');
  await page.getByLabel('Surname').fill('Mokoena');
  await page.getByLabel('Cellphone').fill('082 000 0001');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: 'Thandi Mokoena' }).waitFor();
  await page.getByRole('link', { name: '+ Book' }).click();
  await page.getByRole('heading', { name: 'Book appointment' }).waitFor();
  check(await page.getByText('Thandi Mokoena').first().isVisible(), 'booking from the patient file picks the patient');
  await book(page, { time: '09:00', reason: 'Blood pressure check' });
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await page.getByRole('button', { name: /09:00 · Thandi Mokoena/ }).waitFor();
  check(fake.db.appointments[0].clinician_id === '00000000-0000-0000-0000-00000000000d', 'booked with the doctor (the only clinician) by default');

  // A new caller on WhatsApp, overlapping: warned, allowed
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByRole('button', { name: 'Not registered yet? Book as a new caller' }).click();
  await page.getByLabel("Caller's name").fill('Sipho Dlamini');
  await page.locator('#bk-caller-phone').fill('083 555 1234');
  await book(page, { time: '09:10', reason: 'Flu' });
  await page.getByLabel('Booked by').selectOption('whatsapp');
  await page.getByText(/This overlaps another booking with the same clinician at 09:00/).waitFor();
  check(true, 'an overlapping booking is warned about');
  await page.screenshot({ path: `${OUT}/p5-phone-01-booking.png`, fullPage: true });
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await page.getByRole('button', { name: /09:10 · Sipho Dlamini \(not registered\)/ }).waitFor();
  check(fake.db.appointments.length === 2, 'booked anyway');
  await page.screenshot({ path: `${OUT}/p5-phone-02-diary-day.png` });

  // Today: one tap "Arrived" starts the visit
  await page.goto(BASE + '#/');
  await page.getByText("Today's appointments (2)").waitFor();
  await page.screenshot({ path: `${OUT}/p5-phone-03-today.png` });
  await page.getByRole('button', { name: 'Mark arrived' }).first().click();
  await page.locator('.list .pill', { hasText: 'Arrived' }).first().waitFor();
  const thandi = fake.db.appointments.find((a) => a.reason === 'Blood pressure check');
  check(thandi.status === 'arrived' && fake.db.encounters.some((e) => e.id === thandi.encounter_id && e.reason === 'Blood pressure check'), 'Arrived starts a visit with the booking reason');

  // The caller arrives: register first, then check in
  await page.getByRole('link', { name: /Sipho Dlamini/ }).click();
  await page.getByRole('link', { name: 'Register as a patient' }).click();
  await page.getByRole('heading', { name: 'New patient' }).waitFor();
  check((await page.getByLabel('First name').inputValue()) === 'Sipho' && (await page.getByLabel('Surname').inputValue()) === 'Dlamini' && (await page.getByLabel('Cellphone').inputValue()) === '083 555 1234',
    "the caller's name and phone are filled in");
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('button', { name: /Arrived: start the visit/ }).waitFor();
  const sipho = fake.db.appointments.find((a) => a.reason === 'Flu');
  check(sipho.patient_id && !sipho.caller_name, 'the booking moved to the new patient file');
  await page.waitForTimeout(400); // let the sheet finish sliding up
  await page.screenshot({ path: `${OUT}/p5-phone-04-appointment.png` });
  const reminder = await page.getByRole('link', { name: 'Send reminder' }).getAttribute('href');
  check(reminder.startsWith('https://wa.me/27835551234?text=') && decodeURIComponent(reminder).includes('reminder of your home visit from Omnacare Multidisciplinary Practice'), 'WhatsApp reminder link with the message');
  await page.getByRole('button', { name: /Arrived: start the visit/ }).click();
  await page.getByRole('heading', { name: 'Diary' }).waitFor();
  check(sipho.status === 'arrived', 'checked in after registering');

  // Seen, then bill from the appointment
  await page.getByRole('button', { name: /09:00 · Thandi Mokoena/ }).click();
  await page.getByRole('button', { name: 'Mark as seen' }).click();
  await page.locator('.appt-seen').first().waitFor();
  check(thandi.status === 'seen', 'marked as seen');
  await page.getByRole('button', { name: /09:00 · Thandi Mokoena/ }).click();
  check(await page.getByRole('link', { name: 'Bill this visit' }).isVisible(), 'a seen appointment offers to bill the visit');
  await page.keyboard.press('Escape');

  // Tomorrow: a booking made by mistake can be deleted; another is cancelled and stays
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByLabel('Patient').fill('thandi');
  await page.getByRole('dialog').getByRole('button', { name: /Thandi Mokoena/ }).click();
  await book(page, { date: tomorrow, time: '11:00', reason: 'Follow-up' });
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await page.goto(BASE + `#/diary?date=${tomorrow}`);
  await page.getByRole('button', { name: /11:00 · Thandi Mokoena/ }).click();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.locator('.appt-cancelled').waitFor();
  check(fake.db.appointments.find((a) => a.reason === 'Follow-up').status === 'cancelled', 'cancelled bookings stay in the diary, crossed out');
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByLabel('Patient').fill('sipho');
  await page.getByRole('dialog').getByRole('button', { name: /Sipho Dlamini/ }).click();
  await book(page, { time: '12:00', reason: 'Oops' });
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await page.getByRole('button', { name: /12:00 · Sipho Dlamini/ }).click();
  await page.getByRole('button', { name: 'Delete (made by mistake)' }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.appt')].some((b) => b.textContent.includes('12:00')));
  check(!fake.db.appointments.some((a) => a.reason === 'Oops'), 'a future booking made by mistake can be deleted');

  await page.getByRole('tab', { name: 'Week' }).click();
  await page.getByText(/^Week of/).waitFor();
  await page.screenshot({ path: `${OUT}/p5-phone-05-week.png`, fullPage: true });
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no sideways scrolling on the phone diary');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('doctor, desktop (same diary)');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 }, fake);
  await dsk.page.getByRole('link', { name: 'Diary' }).first().click();
  await dsk.page.getByRole('button', { name: /09:10 · Sipho Dlamini/ }).click();
  await dsk.page.getByRole('link', { name: 'Write note' }).waitFor();
  check(true, 'for the doctor, an arrived patient offers "Write note"');
  await dsk.page.keyboard.press('Escape');
  await dsk.page.waitForTimeout(300);
  await dsk.page.screenshot({ path: `${OUT}/p5-desktop-01-diary-day.png` });
  await dsk.page.getByRole('tab', { name: 'Week' }).click();
  await dsk.page.getByText(/^Week of/).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p5-desktop-02-diary-week.png` });
  await dsk.page.goto(BASE + '#/settings');
  await dsk.page.getByLabel('Opens').fill('07:30');
  await dsk.page.getByRole('button', { name: 'Save settings' }).click();
  await dsk.page.getByText('Settings saved.').waitFor();
  check(fake.db.practice_settings[0].diary_start.startsWith('07:30'), 'diary hours saved');
  await dsk.page.goto(BASE + '#/diary');
  await dsk.page.getByText('07:30', { exact: true }).waitFor();
  check(true, 'the diary starts at the new opening time');
  check(!(await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
