import type { ReactNode } from 'react';
import { Logo } from '../../ui/Logo';

/** Navy page with the logo and a white card: sign-in and the authenticator steps. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-brand">
        <Logo size="lg" />
        <p className="auth-sub">Rehabilitation at home · Patient records</p>
      </div>
      <div className="auth-card card">{children}</div>
    </div>
  );
}
