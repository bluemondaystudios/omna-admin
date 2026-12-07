# Omnacare Administrative: build context

(The app is called **Omnacare Administrative**: “Administrative” under the logo, as for KN Physio.)

Handoff document for **Omnacare Administrative**, the in-house patient records, team treatment, billing and practice records system for **Omnacare Multidisciplinary Practice**. It's built by Blue Monday Studios (GitHub org `bluemondaystudios`) **from the KN Physio Administrative code** (`bluemondaystudios/knphysio-admin` 1.3.0, itself built from Vitastar Records), reusing its stack, CI and conventions. Decisions below were made with the developer; don't reopen them unless the developer asks. Items marked **[CONFIRM]** still need an answer.

---

## 1. The practice and the people

- **Practice:** Omnacare Multidisciplinary Practice, **home-based rehabilitation** across South Africa, "from hospital discharge to full recovery, in the comfort of home". K90 Centre, Suite N5B, Cnr North Rand & Rondebult Rd, Jansen Park, Boksburg, 1459 (the same suite as Vitastar). 076 034 4131 · info@omnacare.co.za. Mon–Fri 09:00–17:00. Practice number **[CONFIRM]**.
- **Disciplines:** physiotherapy (post-surgical, orthopaedic and neurological, respiratory and ICU step-down, mobility), occupational therapy (independence, cognitive and neuro rehab, home adaptation, daily living), speech therapy (swallowing, speech and language, cognitive communication), audiology (home hearing tests, hearing aids, auditory rehab).
- **Clinical directors:** **Dr Anoop H. Narotam**, Medical Doctor & Physiotherapist (also the Vitastar GP), and **Ms Faatimah Bibi Essop**, Speech Therapist & Audiologist. Other therapists are added as staff.
- **Who they work with:** private patients, medical aids and case managers (funders), hospitals and doctors who refer.
- **Public website:** https://omnacare.co.za, from repo `edwardmawela222/omnav2` (static, GitHub Pages; `edwardmawela222/omnacare` is the earlier version). Bookings come by phone, email and WhatsApp.
- **Separate from Vitastar:** separate repo, separate database. They're separate responsible parties under POPIA even though Dr Narotam is in both.
- **Developer:** Blue Monday Studios. Explain choices in plain language; the developer shares updates with a non-technical client.

## 2. The product

Custom software paid for **once**, with no software subscription. Everything KN Physio has (patients, medical aid, visits, clinical notes, treatment plans and outcome scores, home exercise programmes, referring practitioners and report letters, billing and claims, expenses, tax-year pack, diary, backup), adapted for **a team of several disciplines treating patients at home**, plus three extras (section 9): team case notes, visit routes, funder reports. The only running cost is database hosting, which the practice pays directly to Supabase.

**Non-goals (for now):** electronic claim submission (needs a switching house), payroll, full accounting, e-prescribing, a patient portal, lab integrations.

**VAT:** a setting, off (not VAT-registered), as in KN Physio.

## 3. Decisions

| Decision | Choice | Why |
|---|---|---|
| App type | PWA, like the others | Phones on home visits, laptops at the office; no app store |
| Repo | `bluemondaystudios/omna-admin` (public: code only) | No patient data or secrets in Git |
| Address | `admin.omnacare.co.za` (developer's choice) | Separate origin from the public site |
| Hosting | GitHub Pages via Actions | Free |
| Backend | **A new Supabase project in Omnacare's name, free plan for now**, Pro later (developer's decision). Project `vcmevjhgpqxmppxmngud` | While on free, the in-app Backup is the only copy; the project pauses after a week unused; storage about 1 GB |
| Clinical access | **The whole clinical team sees every patient's clinical record** (developer's decision, for their "one coordinated team" model). Each note, plan and letter shows who wrote it and their discipline. Every look is logged. Reception sees no clinical information | Coordinated care across disciplines |
| Disciplines | `staff.discipline`: physiotherapy, occupational_therapy, speech_therapy, audiology, speech_audiology, medicine, dietetics, psychology, nursing, other. `staff.job_title` prints on letters (default from the discipline) | One person can hold two (speech_audiology; a job title like "Medical Doctor & Physiotherapist") |
| Visits | **Home visit is the default** visit and booking type | Their whole model is care at home |
| Sign-in | Email + password; authenticator code is a setting, off for now | As KN Physio |
| Numbers | Patient files `OC-00001`; invoices `INV-0001` **[CONFIRM prefixes]**. Payment terms 30 days **[CONFIRM]**. Diary Mon–Fri 09:00–17:00, one-hour slots | As on the website |
| Brand | Website colours: blue `#179bd7` (darker `#0f7aad` for buttons, so white text is readable), purple `#5b3f8a`, navy `#1c2b3a` (top bar, sign-in); Lato text and Montserrat headings, **bundled with the app** (`@fontsource`, no outside requests); logo `src/assets/logo.png` (320px, from the website's 1254px logo) | |

## 4. Architecture

As KN Physio and Vitastar: React + Vite + TypeScript PWA on GitHub Pages; Supabase Auth, Postgres and Storage; **business rules in the database**:

- **Access:** `is_staff()`, `is_clinician()`, `is_admin()` need an active staff row and `mfa_ok()`. No self-escalation (`guard_staff`).
- **Clinical information** (summary, notes, documents, plans, scores, programmes, letters) has no table grants: only security-definer functions, which check `is_clinician()` and log each look in `access_log`. Signed notes and letters are permanent; corrections are addenda or new letters.
- **Billing**, as before: gap-free numbers, frozen issued invoices, void with a reason, claims and payments only on issued invoices, totals and VAT in the database.
- **Logs:** `audit_log` (clinical rows flagged, admins see them only if clinicians) and `access_log` (admins).
- **Never deleted:** patients (archive), memberships (end-dated), expenses (soft delete), documents and files, exercises and referrers (retired), letters.

## 5. Tech stack

React 19, Vite, TypeScript (strict), React Router (hash router), `@supabase/supabase-js` v2 (PKCE), TanStack Query, react-hook-form + zod, jsPDF + autotable, fflate, vite-plugin-pwa, Vitest, `@fontsource/lato` and `@fontsource-variable/montserrat`. Plain CSS with custom properties (token names kept from Vitastar so the CSS is shared: `--navy` is the main action, `--navy-deep` the top bar, `--gold` the light accent, `--purple` the discipline label).

**Carried over:** access-log noise (the clinical record query has `staleTime` 60s, no refetch on focus); `attempt()` around `mutateAsync`; jsPDF can't draw `Intl`'s special spaces (`plainSpaces`); inputs at 16px or more; MFA re-checks keyed on `aal`; `safeSvgDataUrl()` for the MFA QR code. **Supabase refuses `DELETE`/`UPDATE` without `WHERE`** (safeupdate), even inside functions: use `where true` to mean every row. `db_tests.sql` checks every function for it, and the fake refuses a `WHERE`-less delete (migration `0013_icd10_import_fix.sql` fixed the ICD-10 import). `ReferrerPicker` renders its sheet in a portal and stops submit events, so it works inside other forms.

## 6. Repo layout

```
src/lib/            supabase, money, dates, phone, roles, disciplines, progress, exercises, letters, team, route, funding, icd10 (+ tests)
src/lib/pdf/        invoicePdf, programmePdf, letterPdf, funderReportPdf (+ tests)
src/features/       auth, dashboard, patients, clinical, exercises, referrals, billing, diary, expenses, reports, backup, settings, staff, logs, more
src/ui/             AppShell, Logo, Icon, Sheet, EmptyState, PageHeader, Field, Icd10Picker…
supabase/migrations 0001–0010 (from KN Physio, with Omnacare defaults), 0011_disciplines.sql, 0012_team.sql, 0013_icd10_import_fix.sql, 0014_routes.sql, 0015_funders.sql, 0016_patient_master.sql
supabase/tests      supabase_stub.sql (NEVER on the real project), db_tests.sql
supabase/setup      all-migrations.sql (generated), add-first-staff.sql, run-from-github.sql
e2e/phase0–8.cjs    walkthroughs inherited from KN Physio (test names and wording from there; they check shared features)
e2e/omna0.cjs       Omnacare: brand, disciplines on staff, plans, notes and letters
e2e/omna1.cjs       Omnacare: team view, case conferences, actions, My actions
e2e/omna2.cjs       Omnacare: visit routes and the booking's visit address
e2e/omna3.cjs       Omnacare: funders, authorisations, funder reports
e2e/omna4.cjs       Omnacare: cases, the patient master list, accounting switch, several documents at once
```

## 7. Setup (developer)

Step by step in **[SETUP.md](SETUP.md)** (with direct links to project `vcmevjhgpqxmppxmngud`). The database goes in as one paste: `supabase/setup/all-migrations.sql` (`npm run build:setup-sql`; `npm run test:db` checks it's current), then `supabase/setup/add-first-staff.sql` (Dr Narotam, Faatimah Essop and the developer, by login email). From a phone: `supabase/setup/run-from-github.sql`, pinned to a commit; **when migrations change, update the commit hash in that file**.

GitHub: Pages from Actions, custom domain `admin.omnacare.co.za`; Variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. DNS (where omnacare.co.za is managed): CNAME `admin` → `bluemondaystudios.github.io`. A deploy only picks up the variables when it runs: after adding them, re-run the deploy (Actions → Run workflow).

## 8. Security and law (general guidance, not legal advice)

- **POPIA:** health information is special personal information; the practice is the responsible party, Supabase an operator (its DPA). No patient data in Git, logs or analytics. Region: closest on offer; if outside South Africa, tell the practice (s72) **[CONFIRM]**.
- **HPCSA record-keeping:** generally at least 6 years after the last visit; minors until 21. Nothing is deleted. **[CONFIRM]**
- Publishable key only in the browser; `noindex`, `robots.txt` `Disallow: /`, `no-referrer`.

## 9. Phases

- **Phase 0 (done): the Omnacare version.** Copied from KN Physio 1.3.0. Rebranded (name, logo, colours, Lato and Montserrat, icons, PDF colours), practice defaults (address, phone, email, no practice number yet, `OC-` file numbers, 30-day terms, footer "Bringing rehabilitation home", Mon–Fri 09:00–17:00, home visit as the default visit and booking type, reminder text "your home visit from…"). Migration `0011_disciplines.sql`: `staff.discipline` and `staff.job_title` (in `staff_list()` and `add_staff()`), `treatment_plans.discipline` (a new plan takes its author's; `save_plan()` gains `p_discipline`), the clinical record names each note's author discipline and each plan's author, and letters print the author's job title and the plan's discipline ("discharged from speech therapy and audiology"). Starter ICD-10 list widened (stroke, TBI, dysphagia, aphasia, dysarthria, hearing loss, tinnitus, OT and speech encounter codes); outcome scales add Barthel, Berg, MoCA, FOIS and pure-tone average. Staff screen: discipline and title; plan form: discipline; plan card: discipline and author in purple. Wording made team-neutral ("clinicians", not "the doctor").
- **Phase 1 (done): team case notes.** Migration `0012_team.sql`: `case_conferences` (patient, date, staff attendees, others present, discussion, decisions; a draft is private to its author, then `finalise_conference()` makes it permanent; guard trigger) and `case_actions` (description, discipline, who, due date; after finalising only done/undone can change), `save_conference()` (replaces the draft's actions), `delete_draft_conference()`, `set_action_done()` (any clinician), `my_open_actions()` (logged as `view_actions`). Clinical: no grants; `patient_clinical_record()` returns `conferences` (finalised plus own drafts, with attendee names and actions); clinician backups include finalised ones. App: **Team view** (`/patients/:id/team`, linked from the top of the clinical record): who's involved (from signed notes and plans, with discipline), active plans side by side by discipline with goals and latest scores, open actions with tick-off and overdue marking, case conference list; conference editor and finalised view (`/patients/:id/conferences/new|:id`); **My actions** on Today for clinicians. Logic: `src/lib/team.ts` (tested). Walkthrough `e2e/omna1.cjs`.
- **Phase 2 (done): visit routes.** Migration `0014_routes.sql`: `appointments.visit_address` (where a visit happens when it isn't the patient's home: a care home, a relative's house, or a caller's address; empty means the patient's address). The booking form shows "Visit address" for home visits. The diary's appointment query now includes the patient's address. **Visit route** (`/route?date=&who=`; from More, the Diary's Route button, and a "My route today" card on Today for clinicians with home visits): one clinician's day in time order, cancelled and no-shows left out; each stop numbered with time, patient (link), visit type and reason, address (booking's first, then the patient's; a warning when a home visit has none), Maps and Waze links, Call, an "On my way" WhatsApp, and Arrived (checks in and starts the visit); the time between visits, flagged when under 15 minutes or overlapping; "Open route in Google Maps" through the visits still to do, in order, from where the phone is (up to 10 stops). Date arrows and a clinician picker. No travel times or route optimisation (that would need a paid maps service). Logic: `src/lib/route.ts` (tested). Walkthrough `e2e/omna2.cjs`.
- **Phase 3 (done): funder reports.** Migration `0015_funders.sql`: `funders` (medical aids, case managers, insurers…; name unique ignoring case; any staff; never deleted, `active = false`), `authorisations` (administrative, any staff: patient, funder, reference, discipline, sessions authorised, sessions used before the app, valid dates, case manager contact, notes; never deleted, cancelled with a reason), `discipline_covers()` (the combined speech & audiology discipline counts for either), `authorisation_usage(patient_id | null)` (sessions used = used before + visits by a clinician of that discipline within the dates; status active, running_low (≤ 2 left), used_up, expiring (≤ 7 days), expired, not_started, cancelled). `funder_reports` (clinical: no grants; `create_funder_report()` freezes practice, author, patient, current medical aid, funder, the funder's authorisations with usage, every plan in the period with discipline, goals, sessions in the period and first/latest scores, and the clinicians' text per discipline with further sessions requested; guard trigger; `record_funder_report_sent()`; logged as `create_funder_report` and `send_funder_report`). `patient_clinical_record()` returns `funder_reports`; clinician backups include them; `funders` and `authorisations` are in the backup tables. App: More → Funders (`FunderPicker` with “+ New” like `ReferrerPicker`); **Funding and authorisations** on the patient page (usage bar, status, edit, cancel with a reason); **Authorisations to watch** on Today; the team view shows each discipline's funding and a **Funder reports** section; report editor (`/patients/:id/funder-reports/new`: funder, period, summary, one section per discipline with progress and further sessions requested, recommendations); PDF `src/lib/pdf/funderReportPdf.ts`; Send via the share sheet or download plus an email link to the case manager. Wording: `src/lib/funding.ts` (tested). Walkthrough `e2e/omna3.cjs`.
- **Phase 4 (done, 1.4.0): the patient master (Raju's spreadsheet).** Omnacare tracked every patient in one spreadsheet; this replaces it. They don't use the accounting side, so it can be hidden. Migration `0016_patient_master.sql`: `practice_settings.use_accounting` (Settings → Accounting; **off** for Omnacare; when off, Billing, Price list, Expenses and Reports leave the menus, Bill buttons and the patient Account section are hidden, and those routes show a "Switched off" page; the data and database rules stay); `patients.town`, `payment_type` (medical aid, cash, EFT) and `cash_rate_cents`; a typed **file number** on a new patient (their existing numbers, upper-cased, unique, can't be changed later; otherwise the next free `OC-` number, skipping typed ones); document kinds `authorisation_letter` and `ma_application` (administrative) and `clinical_info_sheet` (clinical); `cases` (**one active case per patient per discipline**: therapist, start date, active, session length and sessions per week, diagnosis and ICD-10, optional linked authorisation (the PMB number, funder and dates live in `authorisations`), sessions allocated and completed before the app, eight status dates (consent, SOS, FA, AMTP draft, MA application, AMTP final, PMB submitted, authorisation received), commission tick box, assessment invoice pending/invoiced/complete, a 40-character action note; any staff; never deleted, set inactive); `save_case(id, patient, fields, auth)` (writes the case and its authorisation in one step); `case_overview(patient | null)` (one row per case with the sheet's columns: sessions current = visits by a clinician of that discipline in the authorisation's dates, total and balance, steps done and % complete). App: **Cases** on the patient page (+ Case, progress and the next step), case editor (`/patients/:id/cases/new|:caseId`), **Master list** (`/master`, in the rail and under More: search, discipline, therapist, active/inactive, chips for status not complete / 2 or fewer sessions left / assessment invoice open; cards on phones, the sheet's table on laptops; **Excel** downloads every column as CSV); documents can be added several at a time. `cases` is in the backup tables. Logic: `src/lib/cases.ts` (tested). Walkthrough `e2e/omna4.cjs`. The walkthroughs from KN Physio that cover billing start the fake with accounting on.

## 10. Working conventions

Same as the others: feature branch; PR and merge only when the developer asks. Before pushing: `npm test`, `npm run typecheck`, `npm run test:db` (local Postgres 16), the walkthroughs against `vite preview`, and screenshots at 390×844 and 1366×768. Send the developer screenshots of new screens. Keep secrets out of chat, the repo and logs; ask for credentials through the secure form.

## 11. Open questions for the practice

1. The login emails for Dr Narotam and Faatimah Essop.
2. Practice number, bank details, file and invoice prefixes, payment terms (30 days assumed).
3. Which therapists will use it, and their disciplines and HPCSA numbers.
4. Which funders and case managers they work with, how authorisations arrive, and the report layout they expect (phase 3 is built as a general version).
5. Outcome measures each discipline uses, and their common exercises.
6. Existing records to import, if any.
