import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './AuthProvider';
import { requireSupabase } from '../../lib/supabase';
import { idleMinutes } from '../../lib/idle';
import type { StaffProfile } from '../../lib/roles';
import { Logo } from '../../ui/Logo';
import { signOut } from './signOut';
import { AuthLayout } from './AuthLayout';
import { MfaChallenge, MfaEnrol } from './MfaSteps';
import { StaffContext } from './StaffContext';
import { useIdleSignOut } from './useIdleSignOut';

function Splash() {
  return (
    <div className="splash" role="status" aria-live="polite">
      <Logo size="lg" />
      <span className="visually-hidden">Loading…</span>
    </div>
  );
}

/** The sign-in level in the session token: 'aal2' after the authenticator step, else 'aal1'. */
function sessionLevel(token: string | undefined): string {
  if (!token) return 'none';
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: string };
    return payload.aal ?? 'aal1';
  } catch {
    return 'aal1';
  }
}

type MfaState = { step: 'done' } | { step: 'challenge'; factorId: string } | { step: 'enrol' };

function IdleGuard({ minutes, children }: { minutes: number; children: ReactNode }) {
  useIdleSignOut(minutes);
  return <>{children}</>;
}

/** Only active staff who passed both sign-in steps get past this point. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, session } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const userId = session?.user.id;
  // Re-check only when the sign-in level changes (after the second step), not on every token refresh:
  // the browser refreshes the token when you come back from the authenticator app, and re-checking then
  // used to restart the authenticator setup with a new QR code.
  const level = sessionLevel(session?.access_token);

  const mfa = useQuery({
    queryKey: ['mfa', userId, level],
    enabled: !!userId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<MfaState> => {
      const auth = requireSupabase().auth;
      const { data: level, error } = await auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) throw error;
      if (level.currentLevel === 'aal2') return { step: 'done' };
      const { data: factors, error: listError } = await auth.mfa.listFactors();
      if (listError) throw listError;
      const verified = factors.totp.find((f) => f.status === 'verified');
      return verified ? { step: 'challenge', factorId: verified.id } : { step: 'enrol' };
    },
  });

  const staff = useQuery({
    queryKey: ['whoami', userId, level],
    enabled: !!userId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<StaffProfile | null> => {
      const { data, error } = await requireSupabase().rpc('whoami');
      if (error) throw error;
      return ((data as StaffProfile[] | null) ?? [])[0] ?? null;
    },
  });

  const settings = useQuery({
    queryKey: ['idle-minutes', userId],
    enabled: !!staff.data?.mfa_ok,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('practice_settings').select('idle_sign_out_minutes').single();
      if (error) throw error;
      return data.idle_sign_out_minutes as number;
    },
  });

  if (!ready) return <Splash />;
  if (!session) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (staff.isPending || mfa.isPending) return <Splash />;

  if (staff.data === null) {
    return (
      <AuthLayout>
        <h1>Account not set up yet</h1>
        <p className="muted">
          You're signed in as <strong>{session.user.email}</strong>, but this account hasn't been given access to the
          records. Ask the practice admin to add you as staff.
        </p>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>
          Sign out
        </button>
      </AuthLayout>
    );
  }

  if (mfa.isError || staff.isError) {
    return (
      <AuthLayout>
        <h1>Couldn't check your account</h1>
        <p className="muted">Check your signal or Wi-Fi, then try again.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={() => void queryClient.invalidateQueries()}>
          Try again
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>
          Sign out
        </button>
      </AuthLayout>
    );
  }

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['mfa'] });
  // The database says whether this session is good enough: either the practice doesn't require the
  // authenticator step (Settings), or it was done. Only otherwise ask for it.
  if (staff.data.mfa_ok) {
    return (
      <StaffContext.Provider value={staff.data}>
        <IdleGuard minutes={idleMinutes(settings.data)}>{children}</IdleGuard>
      </StaffContext.Provider>
    );
  }
  if (mfa.data.step === 'enrol') return <MfaEnrol onDone={refresh} />;
  if (mfa.data.step === 'challenge') return <MfaChallenge factorId={mfa.data.factorId} onDone={refresh} />;

  return (
    <StaffContext.Provider value={staff.data}>
      <IdleGuard minutes={idleMinutes(settings.data)}>{children}</IdleGuard>
    </StaffContext.Provider>
  );
}
