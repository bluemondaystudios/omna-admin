import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { useStaff } from '../auth/StaffContext';
import { signOut } from '../auth/signOut';
import { roleLabel } from '../../lib/roles';
import { useAccounting } from '../../lib/api';
import { Icon, type IconName } from '../../ui/Icon';

const ITEMS: { label: string; icon: IconName; hint: string; to?: string; adminOnly?: boolean; phoneOnly?: boolean; clinicianOnly?: boolean; accounting?: boolean }[] = [
  { label: 'Patient master', icon: 'idCard', hint: 'Every case: sessions, authorisations, status checklist; export to Excel', to: '/master' },
  { label: 'Billing', icon: 'invoice', hint: 'Invoices, payments and medical aid claims', to: '/billing', phoneOnly: true, accounting: true },
  { label: 'Visit route', icon: 'home', hint: 'A clinician’s home visits for the day, in order, with maps', to: '/route' },
  { label: 'Exercise library', icon: 'person', hint: 'Exercises for home programmes (clinicians)', to: '/exercises', clinicianOnly: true },
  { label: 'Funders', icon: 'shield', hint: 'Medical aids and case managers who authorise therapy', to: '/funders' },
  { label: 'Referring practitioners', icon: 'users', hint: 'Doctors who send patients, for referrals and letters', to: '/referrers' },
  { label: 'Settings', icon: 'settings', hint: 'Practice, bank, VAT and ICD-10 list', to: '/settings' },
  { label: 'Price list', icon: 'invoice', hint: 'Usual fees with tariff codes', to: '/settings/prices', accounting: true },
  { label: 'Staff', icon: 'shield', hint: 'Who has access, and their role', to: '/staff' },
  { label: 'Access log', icon: 'clock', hint: 'Who opened clinical information (admins)', to: '/access-log', adminOnly: true },
  { label: 'Expenses', icon: 'receipt', hint: 'Practice costs with receipt photos', to: '/expenses', accounting: true },
  { label: 'Reports and export', icon: 'chart', hint: 'Tax-year totals and the pack for SARS', to: '/reports', accounting: true },
  { label: 'Backup', icon: 'download', hint: 'Download everything (admins)', to: '/backup', adminOnly: true },
];

export function MorePage() {
  const { session } = useAuth();
  const staff = useStaff();
  const accounting = useAccounting();
  const [busy, setBusy] = useState(false);

  return (
    <div className="page">
      <div className="page-head">
        <h1>More</h1>
        {session?.user.email ? (
          <p className="muted">
            Signed in as {session.user.email} {staff ? <span className="role-badge">{roleLabel(staff)}</span> : null}
          </p>
        ) : null}
      </div>

      <ul className="list card">
        {ITEMS.filter((item) => (!item.adminOnly || staff?.is_admin) && (!item.clinicianOnly || staff?.role === 'clinician') && (!item.accounting || accounting)).map((item) => (
          <li key={item.label} className={item.phoneOnly ? 'phone-only' : undefined}>
            {item.to ? (
              <Link to={item.to} className="list-row">
                <span className="list-icon">
                  <Icon name={item.icon} />
                </span>
                <span className="list-main">
                  <strong>{item.label}</strong>
                  <span className="muted small">{item.hint}</span>
                </span>
                <Icon name="chevron" className="muted" />
              </Link>
            ) : (
              <div className="list-row is-disabled" aria-disabled="true">
                <span className="list-icon">
                  <Icon name={item.icon} />
                </span>
                <span className="list-main">
                  <strong>{item.label}</strong>
                  <span className="muted small">{item.hint}</span>
                </span>
                <span className="muted small">Soon</span>
              </div>
            )}
          </li>
        ))}
      </ul>

      <ul className="list card">
        <li>
          <button type="button" className="list-row" disabled={busy}
            onClick={async () => {
              setBusy(true);
              await signOut();
            }}>
            <span className="list-icon">
              <Icon name="logout" />
            </span>
            <span className="list-main">
              <strong>{busy ? 'Signing out…' : 'Sign out'}</strong>
            </span>
          </button>
        </li>
      </ul>

      <p className="muted small center">Omnacare Administrative v{__APP_VERSION__} · Built by Blue Monday Studios</p>
    </div>
  );
}
