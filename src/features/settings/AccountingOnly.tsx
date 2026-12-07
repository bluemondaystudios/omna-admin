import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSettings } from '../../lib/api';
import { PageHeader } from '../../ui/PageHeader';

/** Billing, expenses and reports open only when the practice uses accounting (Settings → Accounting). */
export function AccountingOnly({ children }: { children: ReactNode }) {
  const q = useSettings();
  if (!q.data) return <div className="page" aria-busy="true" />;
  if (q.data.use_accounting) return <>{children}</>;
  return (
    <div className="page">
      <PageHeader title="Switched off" back="/" />
      <p>Billing, expenses and the tax-year reports aren't in use at this practice. Nothing has been deleted.</p>
      <p className="muted small">An admin can switch them on in <Link to="/settings">Settings → Accounting</Link>.</p>
    </div>
  );
}
