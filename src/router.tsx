import { FundersPage } from './features/funding/FundersPage';
import { FunderReportEditorPage } from './features/funding/FunderReportEditorPage';
import { RoutePage } from './features/route/RoutePage';
import { TeamPage } from './features/team/TeamPage';
import { ConferencePage } from './features/team/ConferencePage';
import { LetterEditorPage } from './features/referrals/LetterEditorPage';
import { ReferrersPage } from './features/referrals/ReferrersPage';
import { ExerciseLibraryPage } from './features/exercises/ExerciseLibraryPage';
import { ProgrammeEditorPage } from './features/exercises/ProgrammeEditorPage';
import { createHashRouter, Navigate } from 'react-router';
import { AppShell } from './ui/AppShell';
import { RequireAuth } from './features/auth/RequireAuth';
import { SignInPage } from './features/auth/SignInPage';
import { HomePage } from './features/dashboard/HomePage';
import { PatientsPage } from './features/patients/PatientsPage';
import { lazy, Suspense } from 'react';
import { BillingPage } from './features/billing/BillingPage';
import { InvoiceEditorPage } from './features/billing/InvoiceEditorPage';
import { PriceListPage } from './features/settings/PriceListPage';
import { ExpenseDetail, ExpensesPage, LogExpensePage } from './features/expenses/ExpensePages';
import { ReportsPage } from './features/reports/ReportsPage';
import { AccountingOnly } from './features/settings/AccountingOnly';
import { CaseEditorPage } from './features/cases/CaseEditorPage';
import { MasterPage } from './features/cases/MasterPage';
import { BackupPage } from './features/backup/BackupPage';
import { DiaryPage } from './features/diary/DiaryPage';

// The PDF library is large, so the invoice screen (which builds PDFs) loads on first use.
const InvoiceDetailPage = lazy(() => import('./features/billing/InvoiceDetailPage'));
import { MorePage } from './features/more/MorePage';
import { PatientDetail } from './features/patients/PatientDetail';
import { EditPatientPage, NewPatientPage } from './features/patients/PatientEditPages';
import { SettingsPage } from './features/settings/SettingsPage';
import { StaffPage } from './features/staff/StaffPage';
import { ClinicalRecordPage } from './features/clinical/ClinicalRecordPage';
import { NoteEditorPage } from './features/clinical/NoteEditorPage';
import { AccessLogPage } from './features/logs/AccessLogPage';

// Hash routes (#/patients) because GitHub Pages can't rewrite deep links to index.html.
export const router = createHashRouter([
  { path: '/sign-in', element: <SignInPage /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'patients', element: <PatientsPage /> },
      { path: 'patients/new', element: <NewPatientPage /> },
      { path: 'patients/:id', element: <PatientDetail /> },
      { path: 'patients/:id/edit', element: <EditPatientPage /> },
      { path: 'patients/:id/clinical', element: <ClinicalRecordPage /> },
      { path: 'patients/:id/notes/new', element: <NoteEditorPage /> },
      { path: 'patients/:id/notes/:noteId', element: <NoteEditorPage /> },
      { path: 'patients/:id/programmes/new', element: <ProgrammeEditorPage /> },
      { path: 'patients/:id/programmes/:programmeId', element: <ProgrammeEditorPage /> },
      { path: 'exercises', element: <ExerciseLibraryPage /> },
      { path: 'patients/:id/letters/new', element: <LetterEditorPage /> },
      { path: 'referrers', element: <ReferrersPage /> },
      { path: 'patients/:id/team', element: <TeamPage /> },
      { path: 'route', element: <RoutePage /> },
      { path: 'funders', element: <FundersPage /> },
      { path: 'patients/:id/funder-reports/new', element: <FunderReportEditorPage /> },
      { path: 'patients/:id/conferences/new', element: <ConferencePage /> },
      { path: 'patients/:id/conferences/:conferenceId', element: <ConferencePage /> },
      { path: 'access-log', element: <AccessLogPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'staff', element: <StaffPage /> },
      { path: 'billing', element: <AccountingOnly><BillingPage /></AccountingOnly> },
      { path: 'billing/new', element: <AccountingOnly><InvoiceEditorPage /></AccountingOnly> },
      { path: 'billing/:id/edit', element: <AccountingOnly><InvoiceEditorPage /></AccountingOnly> },
      {
        path: 'billing/:id',
        element: (
          <AccountingOnly>
            <Suspense fallback={<div className="page" aria-busy="true" />}>
              <InvoiceDetailPage />
            </Suspense>
          </AccountingOnly>
        ),
      },
      { path: 'settings/prices', element: <AccountingOnly><PriceListPage /></AccountingOnly> },
      { path: 'expenses', element: <AccountingOnly><ExpensesPage /></AccountingOnly> },
      { path: 'expenses/new', element: <AccountingOnly><LogExpensePage /></AccountingOnly> },
      { path: 'expenses/:id', element: <AccountingOnly><ExpenseDetail /></AccountingOnly> },
      { path: 'reports', element: <AccountingOnly><ReportsPage /></AccountingOnly> },
      { path: 'diary', element: <DiaryPage /> },
      { path: 'master', element: <MasterPage /> },
      { path: 'patients/:id/cases/new', element: <CaseEditorPage /> },
      { path: 'patients/:id/cases/:caseId', element: <CaseEditorPage /> },
      { path: 'backup', element: <BackupPage /> },
      { path: 'more', element: <MorePage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
