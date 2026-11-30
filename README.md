# Omnacare Administrative

Patient records, team treatment plans, billing and practice records for Omnacare Multidisciplinary Practice (home-based rehabilitation: physiotherapy, occupational therapy, speech therapy and audiology). Built from KN Physio Administrative and Vitastar Records. It's an installable web app (PWA) backed by Supabase. Built by Blue Monday Studios.

The full specification and decisions are in [`CLAUDE.md`](CLAUDE.md). **Setting it up:** [`SETUP.md`](SETUP.md).

## Run it locally

```bash
npm ci
cp .env.example .env.local      # fill in the Supabase URL and publishable key
npm run dev
```

## Checks

```bash
npm run typecheck
npm test                        # unit tests (Vitest)
npm run test:db                 # database rules on a throwaway PostgreSQL 16 (uses PGHOST, PGUSER, PGPASSWORD)
```

`npm run test:db` must end with `ALL TESTS PASSED`. It uses a fake stand-in for Supabase's auth and storage, so **never** point it at the real project.

## What's protected, in plain words

- Only staff can get in. An authenticator-app code can be switched on in Settings.
- Every clinician in the team sees each patient's clinical record (the practice's choice), labelled with who wrote what and in which discipline. Reception never does, and the developer's account can't.
- Every time someone opens a patient's clinical record or a document, it's logged.
- Signed notes, letters, documents, patients and issued invoices can't be deleted or quietly changed.
