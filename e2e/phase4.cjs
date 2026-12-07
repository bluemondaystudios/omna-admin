// Phase 4 walkthrough: expenses with receipt photos, tax-year report, export pack, backup and its reminder.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase4.cjs
const { createRequire } = require('node:module');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const req = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = req('playwright');
const { unzipSync, strFromU8 } = require('fflate');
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
  const fake = createFakeSupabase({ today, as, accounting: true });
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: 'block', acceptDownloads: true });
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

async function download(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), click()]);
  const file = path.join(os.tmpdir(), dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), files: unzipSync(new Uint8Array(fs.readFileSync(file))) };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('doctor (clinician admin), phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });
  await page.getByText('No backup made yet.').waitFor();
  check(true, 'Today reminds an admin that no backup has been made');
  await page.screenshot({ path: `${OUT}/p4-phone-01-today-backup-reminder.png` });

  // Expense with a receipt photo
  await page.goto(BASE + '#/expenses/new');
  await page.getByRole('heading', { name: 'Log expense' }).waitFor();
  await page.getByTestId('receipt-picker').setInputFiles('src/assets/logo.png');
  await page.getByAltText('Receipt').waitFor();
  await page.getByLabel('Amount', { exact: true }).fill('1150');
  await page.getByLabel('VAT, if shown').fill('150');
  await page.getByRole('radio', { name: 'Treatment supplies' }).click();
  await page.getByLabel(/Supplier/).fill('Medical Wholesaler');
  await page.screenshot({ path: `${OUT}/p4-phone-02-log-expense.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save expense' }).click();
  await page.getByText('Expense saved.').waitFor();
  const e1 = fake.db.expenses[0];
  check(e1.amount_cents === 115000 && e1.vat_cents === 15000 && e1.category === 'medical_supplies' && /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/.test(e1.receipt_path), 'expense saved with VAT and its receipt photo path');
  check(fake.storage.has(`receipts/${e1.receipt_path}`), 'receipt photo uploaded');

  // Without a photo: asks first
  await page.goto(BASE + '#/expenses/new');
  await page.getByLabel('Amount', { exact: true }).fill('12000');
  await page.getByRole('radio', { name: 'Rent' }).click();
  await page.getByRole('button', { name: 'Save expense' }).click();
  await page.getByRole('heading', { name: 'Save without a receipt photo?' }).waitFor();
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await page.getByText('Expense saved.').waitFor();
  check(fake.db.expenses.length === 2, 'saving without a photo asks first, then saves');

  // Delete (soft) a third one
  await page.goto(BASE + '#/expenses/new');
  await page.getByLabel('Amount', { exact: true }).fill('50');
  await page.getByRole('radio', { name: 'Bank charges' }).click();
  await page.getByRole('button', { name: 'Save expense' }).click();
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await page.getByText('Expense saved.').waitFor();
  await page.getByRole('link', { name: /Bank charges/ }).click();
  await page.getByRole('button', { name: 'Delete expense' }).click();
  await page.getByRole('heading', { name: 'Expenses' }).waitFor();
  check(fake.db.expenses.length === 3 && fake.db.expenses.filter((x) => x.deleted_at).length === 1, 'deleting keeps the record (soft delete)');
  await page.screenshot({ path: `${OUT}/p4-phone-03-expenses.png` });

  // An invoice paid this year, for the report
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill('Thandi');
  await page.getByLabel('Surname').fill('Mokoena');
  await page.getByLabel('Cellphone').fill('082 000 0001');
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: 'Thandi Mokoena' }).waitFor();
  await page.getByRole('link', { name: '+ New invoice' }).click();
  await page.getByLabel('Description').fill('GP consultation');
  await page.getByLabel('ICD-10 codes').fill('I10');
  await page.getByLabel('ICD-10 codes').press('Enter');
  await page.getByLabel('Unit price').fill('520');
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByRole('heading', { name: 'INV-0001' }).waitFor();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByRole('button', { name: 'Record R 520,00' }).click();
  await page.locator('.page-head .pill', { hasText: 'Paid' }).waitFor();

  // Reports
  await page.goto(BASE + '#/reports');
  await page.getByText('R 520,00').first().waitFor();
  check(await page.getByText('R 13 150,00').first().isVisible(), 'report: received R520.00, expenses R13 150.00 (the deleted one left out)');
  check(await page.getByText('VAT on expense slips: R 150,00').isVisible() || await page.getByText(/VAT on expense slips/).isVisible(), 'report shows VAT on expense slips');
  await page.screenshot({ path: `${OUT}/p4-phone-04-reports.png`, fullPage: true });

  const pack = await download(page, () => page.getByRole('button', { name: /Export .* pack/ }).click());
  const names = Object.keys(pack.files);
  const root = names[0].split('/')[0];
  check(/^Omnacare-records-\d{4}-\d{2}$/.test(root), `export pack ${pack.name}`);
  for (const f of ['summary.csv', 'invoices.csv', 'payments.csv', 'claims.csv', 'expenses.csv', 'README.txt', 'invoices/INV-0001.pdf']) {
    check(names.includes(`${root}/${f}`), `pack has ${f}`);
  }
  check(names.some((n) => n.startsWith(`${root}/receipts/`) && n.includes('_medical_supplies_1150.00_')), 'pack has the receipt photo, named date_category_amount_id');
  const invCsv = strFromU8(pack.files[`${root}/invoices.csv`]);
  const raw = pack.files[`${root}/invoices.csv`];
  check(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf && invCsv.includes('INV-0001,issued') && !invCsv.includes('I10'), 'invoices.csv opens in Excel (BOM) and has no diagnosis codes');
  check(strFromU8(pack.files[`${root}/expenses.csv`]).includes('Treatment supplies,Medical Wholesaler,,Card,1150.00,150.00'), 'expenses.csv lists the expense with VAT');
  await page.getByText(/Saved .*\.zip/).waitFor();

  // Backup with clinical records and documents
  fake.db.clinical_notes.push({ id: 'n1', patient_id: fake.db.patients[0].id, encounter_id: null, amends_note_id: null, body: 'Signed note', icd10_codes: ['I10'], author: '00000000-0000-0000-0000-00000000000d', created_at: today, updated_at: today, signed_at: today });
  await page.goto(BASE + '#/backup');
  await page.getByText('You are a clinician, so this backup also includes').waitFor();
  await page.getByLabel(/Include patient documents/).check();
  const backup = await download(page, () => page.getByRole('button', { name: 'Download everything' }).click());
  const bRoot = Object.keys(backup.files)[0].split('/')[0];
  const data = JSON.parse(strFromU8(backup.files[`${bRoot}/data.json`]));
  check(data.format === 'omnacare-records-backup' && data.includes_clinical === true && data.tables.clinical_notes.length === 1, 'backup data.json includes the signed clinical notes');
  check(data.tables.patients.length === 1 && data.tables.expenses.length === 3, 'backup has every patient, and every expense (the deleted one too)');
  check(Object.keys(backup.files).includes(`${bRoot}/invoices/INV-0001.pdf`), 'backup has the invoice PDF');
  check(fake.db.access_log.some((l) => l.action === 'export_clinical'), 'a backup with clinical records is logged');
  await page.getByText(/Saved .*\.zip/).waitFor();
  await page.screenshot({ path: `${OUT}/p4-phone-05-backup.png`, fullPage: true });
  await page.goto(BASE + '#/');
  await page.getByRole('heading', { name: /Good/ }).waitFor();
  check((await page.getByText('No backup made yet.').count()) === 0, 'the reminder goes away after a backup');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('doctor, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  await dsk.page.goto(BASE + '#/expenses/new');
  await dsk.page.getByRole('heading', { name: 'Log expense' }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p4-desktop-01-log-expense.png` });
  await dsk.page.goto(BASE + '#/reports');
  await dsk.page.getByRole('heading', { name: 'Reports' }).waitFor();
  await dsk.page.waitForTimeout(300);
  await dsk.page.screenshot({ path: `${OUT}/p4-desktop-02-reports.png` });
  check(!(await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  check((await rec.page.getByText('No backup made yet.').count()) === 0, 'reception gets no backup reminder');
  await rec.page.goto(BASE + '#/more');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check((await rec.page.getByRole('link', { name: /Backup/ }).count()) === 0, 'reception has no Backup');
  await rec.page.goto(BASE + '#/backup');
  await rec.page.getByRole('heading', { name: 'More' }).waitFor();
  check(true, 'typing the backup address sends reception back');
  await rec.page.goto(BASE + '#/expenses/new');
  await rec.page.getByLabel('Amount', { exact: true }).fill('300');
  await rec.page.getByRole('radio', { name: 'Office supplies' }).click();
  await rec.page.getByRole('button', { name: 'Save expense' }).click();
  await rec.page.getByRole('button', { name: 'Save anyway' }).click();
  await rec.page.getByText('Expense saved.').waitFor();
  check(true, 'reception can log an expense');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
