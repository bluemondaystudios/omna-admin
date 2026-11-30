import { useEffect, useState, type FormEvent } from 'react';
import { friendlyError, requireSupabase } from '../../lib/supabase';
import { AuthLayout } from './AuthLayout';
import { signOut } from './signOut';

function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor="code">6-digit code</label>
      <input
        id="code"
        className="input code-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={6}
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
    </div>
  );
}

function SignOutLink() {
  return (
    <button type="button" className="btn-link" onClick={() => void signOut()}>
      Sign out
    </button>
  );
}

/** Second step of signing in: the code from the authenticator app. */
export function MfaChallenge({ factorId, onDone }: { factorId: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await requireSupabase().auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (error) {
      setError(friendlyError(error));
      setCode('');
    } else onDone();
  }

  return (
    <AuthLayout>
      <form className="form" onSubmit={onSubmit} noValidate>
        <h1>Enter your code</h1>
        <p className="muted">Open your authenticator app and type the 6-digit code for Omnacare Administrative.</p>
        <CodeField value={code} onChange={setCode} />
        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || code.length !== 6}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
        <p className="muted small">
          Lost your phone? Ask the practice admin to reset your authenticator. <SignOutLink />
        </p>
      </form>
    </AuthLayout>
  );
}

/** Supabase returns the QR as `data:image/svg+xml;utf-8,<svg…>` unencoded; characters like # would cut it short. */
export function safeSvgDataUrl(qr: string): string {
  const raw = qr.replace(/^data:image\/svg\+xml;[^,]*,/, '');
  return raw.trimStart().startsWith('<') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw)}` : qr;
}

interface Enrolment {
  factorId: string;
  qr: string;
  secret: string;
}

/** First sign-in: link an authenticator app (Google Authenticator, Microsoft Authenticator, ...). */
export function MfaEnrol({ onDone }: { onDone: () => void }) {
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const auth = requireSupabase().auth;
      // Clear out a half-finished setup from an earlier visit, then start a fresh one.
      const { data: factors } = await auth.mfa.listFactors();
      for (const f of factors?.all ?? []) {
        if (f.status === 'unverified') await auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await auth.mfa.enroll({ factorType: 'totp', friendlyName: `Omnacare Administrative ${new Date().toISOString().slice(0, 10)}` });
      if (!active) return;
      if (error || !data) setError(friendlyError(error));
      else setEnrolment({ factorId: data.id, qr: safeSvgDataUrl(data.totp.qr_code), secret: data.totp.secret });
    })();
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrolment) return;
    setBusy(true);
    setError(null);
    const { error } = await requireSupabase().auth.mfa.challengeAndVerify({ factorId: enrolment.factorId, code });
    setBusy(false);
    if (error) {
      setError(friendlyError(error));
      setCode('');
    } else onDone();
  }

  return (
    <AuthLayout>
      <form className="form" onSubmit={onSubmit} noValidate>
        <h1>Protect your account</h1>
        <p className="muted">
          Patient records need a second step when you sign in. You'll do this once on this account.
        </p>
        <ol className="steps">
          <li>Install an authenticator app on your phone (Google Authenticator or Microsoft Authenticator).</li>
          <li>In the app, add an account and scan this code.</li>
          <li>Type the 6-digit code the app shows.</li>
        </ol>
        {enrolment ? (
          <>
            <div className="qr">
              <img src={enrolment.qr} alt="QR code for your authenticator app" />
            </div>
            <details>
              <summary className="small">Can't scan? Type this key instead</summary>
              <p className="secret">{enrolment.secret}</p>
            </details>
          </>
        ) : !error ? (
          <p className="muted" role="status">Preparing…</p>
        ) : null}
        <CodeField value={code} onChange={setCode} />
        {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
        <button type="submit" className="btn btn-primary btn-block" disabled={!enrolment || busy || code.length !== 6}>
          {busy ? 'Checking…' : 'Turn on and continue'}
        </button>
        <p className="muted small">
          <SignOutLink />
        </p>
      </form>
    </AuthLayout>
  );
}
