// Phase 3 walkthrough: ICD-10 import, price list, invoices (cash and medical aid), claims, payments, PDF, void, VAT.
//   VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test npm run build
//   npx vite preview --port 4173 &
//   node e2e/phase3.cjs
const { createRequire } = require('node:module');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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

// A small made-up file laid out like the Department of Health's ICD-10 MIT CSV
const MIT = path.join(os.tmpdir(), 'icd10-mit-sample.csv');
fs.writeFileSync(MIT, 'ICD10_3_Code,ICD10_Code,WHO_Full_Desc,Valid_ICD10_ClinicalUse,Valid_ICD10_Primary,Gender\n' +
  'I10,I10,Essential (primary) hypertension,Y,Y,\n' +
  'E11,E11.9,"Type 2 diabetes mellitus, without complications",Y,Y,\n' +
  'J06,J06,"Acute upper respiratory infections of multiple and unspecified sites",N,N,\n' +
  'J06,J06.9,"Acute upper respiratory infection, unspecified",Y,Y,\n' +
  'R51,R51,Headache,Y,Y,\n');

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

async function newPatient(page, first, last, phone) {
  await page.goto(BASE + '#/patients/new');
  await page.getByLabel('First name').fill(first);
  await page.getByLabel('Surname').fill(last);
  await page.getByLabel('Cellphone').fill(phone);
  await page.getByRole('button', { name: 'Save patient' }).click();
  await page.getByRole('heading', { name: `${first} ${last}` }).waitFor();
  return page.url().split('#/patients/')[1];
}

async function download(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
  const file = path.join(os.tmpdir(), dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  console.log('doctor (admin), phone');
  const { ctx, page, fake, errors } = await open(browser, 'doctor', { width: 390, height: 844 });

  // ICD-10 list import
  await page.goto(BASE + '#/settings');
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  check(await page.getByText('Using a short starter list').isVisible(), 'before import: the starter list is in use');
  await page.getByTestId('mit-file').setInputFiles(MIT);
  await page.getByText(/Found 5 codes in icd10-mit-sample\.csv/).waitFor();
  check(await page.getByText('1 are marked not valid for claims').isVisible(), 'the file is read: 5 codes, 1 not valid for claims');
  await page.getByRole('button', { name: /Replace the list with these 5 codes/ }).click();
  await page.getByText('Imported 5 codes.').waitFor();
  check(fake.db.icd10_codes.length === 5 && fake.db.practice_settings[0].icd10_source === 'icd10-mit-sample.csv', 'ICD-10 list imported');
  await page.getByText(/Using the list imported/).waitFor();
  await page.screenshot({ path: `${OUT}/p3-phone-01-icd10-import.png`, fullPage: true });

  // Price list
  await page.goto(BASE + '#/settings/prices');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByLabel('Description').fill('GP consultation');
  await page.getByLabel('Tariff code').fill('0190');
  await page.getByLabel('Price').fill('520');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('button', { name: /GP consultation/ }).waitFor();
  check(fake.db.billing_items[0]?.unit_price_cents === 52000, 'price list item saved (R520.00)');

  // Patient with medical aid, a visit and a signed note with I10 (set up directly)
  const pid = await newPatient(page, 'Thandi', 'Mokoena', '082 000 0001');
  const scheme = fake.db.schemes.find((s) => s.name === 'Discovery Health');
  fake.db.medical_aid_memberships.push({ id: 'm-1', patient_id: pid, scheme_id: scheme.id, plan: 'Classic Saver', member_no: '123456789', dependant_code: '00', is_main_member: true, main_member_name: null, main_member_id_number: null, main_member_phone: null, valid_from: null, valid_to: null, created_at: today, updated_at: today });
  fake.db.encounters.push({ id: 'e-1', patient_id: pid, seen_at: new Date().toISOString(), kind: 'in_person', reason: 'Follow-up: blood pressure', clinician_id: '00000000-0000-0000-0000-00000000000d', created_at: today, updated_at: today });
  fake.db.clinical_notes.push({ id: 'n-1', patient_id: pid, encounter_id: 'e-1', amends_note_id: null, body: 'x', icd10_codes: ['I10'], author: '00000000-0000-0000-0000-00000000000d', created_at: today, updated_at: today, signed_at: today });
  await page.reload();
  await page.getByRole('link', { name: 'Bill', exact: true }).first().click();
  await page.getByRole('heading', { name: 'New invoice' }).waitFor();
  await page.getByText("ICD-10 codes from this visit's notes: I10").waitFor();
  check(await page.getByRole('radio', { name: 'Medical aid' }).getAttribute('aria-checked') === 'true', 'a patient with medical aid is billed to the scheme by default');
  await page.getByLabel('From the price list').selectOption({ label: 'Code 0190 · GP consultation · R 520,00'.replace('Code ', '') }).catch(async () => {
    const opts = await page.getByLabel('From the price list').locator('option').allTextContents();
    await page.getByLabel('From the price list').selectOption({ label: opts[1] });
  });
  check((await page.getByLabel('Description').inputValue()) === 'GP consultation', 'price list fills the line');
  check(await page.getByRole('button', { name: 'Remove I10' }).isVisible(), "the visit's ICD-10 code fills the line");
  await page.getByRole('button', { name: 'Add line' }).click();
  await page.getByLabel('Description').nth(1).fill('Blood glucose test');
  await page.getByLabel('Tariff code').nth(1).fill('4057');
  await page.getByLabel('Unit price').nth(1).fill('95,50');
  await page.getByLabel('ICD-10 codes').nth(1).fill('diabetes');
  await page.getByRole('button', { name: /E11\.9/ }).click();
  await page.getByText('R 615,50').first().waitFor();
  check(true, 'live total R615.50');
  await page.screenshot({ path: `${OUT}/p3-phone-02-invoice-editor.png`, fullPage: true });

  // No practice number yet: issuing is refused, draft kept
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByText('Add the practice number (BHF/PCNS) in Settings').waitFor();
  check(fake.db.invoices.length === 1 && fake.db.invoices[0].status === 'draft', 'refused without a practice number; draft kept (only one)');
  await page.goto(BASE + '#/settings');
  await page.getByLabel('Practice number').fill('0123456');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByText('Settings saved.').waitFor();

  // Issue from the draft
  await page.goto(BASE + '#/billing');
  await page.getByRole('link', { name: /Draft · Thandi Mokoena/ }).click();
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByRole('heading', { name: 'INV-0001' }).waitFor();
  check(fake.db.invoices[0].number === 'INV-0001' && fake.db.invoices[0].total_cents === 61550, 'issued as INV-0001 for R615.50');

  // Claim, scheme payment, patient pays the shortfall
  await page.getByRole('button', { name: '+ Record claim' }).click();
  await page.getByLabel("Scheme's reference").fill('DH-778899');
  await page.getByRole('button', { name: 'Record claim', exact: true }).click();
  await page.getByText('Waiting on Discovery Health for R 615,50').waitFor();
  check(true, 'claim recorded; the screen says what the scheme still owes');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByLabel('Amount received').fill('450');
  await page.getByLabel('Reference').fill('Remittance 55');
  await page.getByRole('button', { name: 'Record R 450,00' }).click();
  await page.getByText('R 450,00 · Discovery Health').waitFor();
  await page.getByRole('button', { name: /R 615,50 claimed/ }).click();
  await page.getByLabel('Status').selectOption('part_paid');
  await page.getByRole('button', { name: 'Save claim' }).click();
  await page.getByText('The patient owes R 165,50.').waitFor();
  check(true, 'part paid by the scheme: the patient owes the R165.50 shortfall');
  await page.screenshot({ path: `${OUT}/p3-phone-03-invoice-claim.png`, fullPage: true });
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByRole('radio', { name: 'Patient' }).click();
  await page.getByLabel('Amount received').fill('165,50');
  await page.getByRole('button', { name: 'Record R 165,50' }).click();
  await page.locator('.page-head .pill', { hasText: 'Paid' }).waitFor();
  check(true, 'fully paid: status Paid');
  const pdf1 = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
  check(pdf1.name === 'INV-0001.pdf' && pdf1.bytes.slice(0, 5).toString() === '%PDF-', 'PDF downloads as INV-0001.pdf');
  await page.getByRole('button', { name: 'Share PDF' }).click();
  await page.getByRole('heading', { name: 'PDF downloaded' }).waitFor().catch(() => {});
  check(await page.getByRole('link', { name: 'Open WhatsApp' }).isVisible(), 'where files can’t be shared, the PDF downloads and WhatsApp is offered');
  await page.keyboard.press('Escape');

  // Cash invoice, then void it
  const pid2 = await newPatient(page, 'Sipho', 'Dlamini', '083 555 1234');
  await page.getByRole('link', { name: '+ New invoice' }).click();
  await page.getByRole('heading', { name: 'New invoice' }).waitFor();
  check(await page.getByRole('radio', { name: 'Medical aid' }).isDisabled(), 'no medical aid: cash only');
  await page.getByLabel('Description').fill('Sick note');
  await page.getByLabel('Unit price').fill('150');
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByRole('heading', { name: 'INV-0002' }).waitFor();
  await page.getByRole('button', { name: 'Void invoice' }).click();
  await page.getByLabel('Reason').fill('Billed to the wrong patient');
  await page.getByRole('button', { name: 'Void INV-0002' }).click();
  await page.getByText(/Voided .*: Billed to the wrong patient/).waitFor();
  check(fake.db.invoices.find((i) => i.number === 'INV-0002').status === 'void', 'voided with a reason; keeps its number');

  // VAT on: next invoice is a tax invoice with VAT added
  fake.db.practice_settings[0].vat_registered = true;
  fake.db.practice_settings[0].vat_no = '4123456789';
  await page.goto(BASE + `#/billing/new?patient=${pid2}`);
  await page.reload();
  await page.getByLabel('Description').fill('GP consultation');
  await page.getByLabel('Unit price (excl. VAT)').fill('520');
  await page.getByText('R 598,00').first().waitFor();
  check(await page.getByText('VAT (15%)').isVisible(), 'VAT-registered: the editor adds 15% VAT');
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByRole('heading', { name: 'INV-0003' }).waitFor();
  check(await page.getByText(/^Tax invoice ·/).isVisible(), 'issued as a tax invoice');
  const inv3 = fake.db.invoices.find((i) => i.number === 'INV-0003');
  check(inv3.vat_cents === 7800 && inv3.total_cents === 59800, 'VAT R78.00, total R598.00');
  await page.screenshot({ path: `${OUT}/p3-phone-04-tax-invoice.png`, fullPage: true });

  await page.goto(BASE + '#/billing');
  await page.getByRole('link', { name: /INV-0003/ }).waitFor();
  await page.screenshot({ path: `${OUT}/p3-phone-05-billing.png` });
  await page.getByRole('tab', { name: /Void/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('ul.list .list-row').length === 1);
  check(true, 'the Void filter shows the voided invoice only');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();

  console.log('doctor, desktop');
  const dsk = await open(browser, 'doctor', { width: 1366, height: 768 });
  const p3 = await newPatient(dsk.page, 'Lerato', 'Nkosi', '071 222 3333');
  await dsk.page.goto(BASE + `#/billing/new?patient=${p3}`);
  await dsk.page.getByLabel('Description').fill('GP consultation');
  await dsk.page.getByLabel('Tariff code').fill('0190');
  await dsk.page.getByLabel('Unit price').fill('520');
  await dsk.page.getByLabel('ICD-10 codes').fill('R51');
  await dsk.page.getByLabel('ICD-10 codes').press('Enter');
  await dsk.page.screenshot({ path: `${OUT}/p3-desktop-01-editor.png` });
  await dsk.page.getByRole('button', { name: 'Issue invoice' }).click();
  await dsk.page.getByRole('heading', { name: 'INV-0001' }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p3-desktop-02-invoice.png` });
  await dsk.page.goto(BASE + '#/billing');
  await dsk.page.getByRole('link', { name: /INV-0001/ }).waitFor();
  await dsk.page.screenshot({ path: `${OUT}/p3-desktop-03-billing.png` });
  const side = await dsk.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!side, 'no sideways scrolling on desktop');
  check(dsk.errors.length === 0, 'no page errors on desktop');
  await dsk.ctx.close();

  console.log('reception, phone');
  const rec = await open(browser, 'reception', { width: 390, height: 844 });
  await rec.page.goto(BASE + '#/settings');
  await rec.page.getByText('Only an admin can change these').waitFor();
  check((await rec.page.getByRole('button', { name: 'Choose ICD-10 file' }).count()) === 0, 'reception cannot import the ICD-10 list');
  await rec.page.goto(BASE + '#/settings/prices');
  await rec.page.getByText('Only an admin can change the price list').waitFor();
  check((await rec.page.getByRole('button', { name: 'Add' }).count()) === 0, 'reception cannot change the price list');
  const p4 = await newPatient(rec.page, 'Ayanda', 'Zulu', '060 000 0000');
  await rec.page.goto(BASE + `#/billing/new?patient=${p4}`);
  await rec.page.getByLabel('Description').fill('Consultation');
  await rec.page.getByLabel('Unit price').fill('520');
  await rec.page.getByRole('button', { name: 'Issue invoice' }).click();
  await rec.page.getByRole('heading', { name: 'INV-0001' }).waitFor();
  check(true, 'reception can bill a cash patient');
  check(rec.errors.length === 0, 'no page errors for reception');
  await rec.ctx.close();

  await browser.close();
  console.log('ALL UI CHECKS PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
