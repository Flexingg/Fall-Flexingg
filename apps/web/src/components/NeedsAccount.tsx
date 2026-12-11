import { useState, type ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { SignInButtons } from '../pages/Login';
import { ErrorBox, Header, Screen } from './ui';

/** Friends and challenges need a Cor925 account; someone trying the app without one is offered it. */
export function NeedsAccount({ what, children }: { what: string; children: ReactNode }) {
  const { mode, signInWithGoogle, signInWithApple } = useAuth();
  const [busy, setBusy] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState<unknown>(null);
  if (mode !== 'local') return children;

  async function run(which: 'google' | 'apple', fn: () => Promise<void>) {
    setBusy(which);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Header title={what} />
      <div className="card stack" style={{ gap: 12 }}>
        <div style={{ fontWeight: 700 }}>Sign in to compete with friends</div>
        <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>
          Friends and challenges need an account so your crew can see the scores. Your health data
          stays on this phone either way: only daily scores for challenges you join are shared.
        </p>
        <SignInButtons busy={busy} run={run} google={signInWithGoogle} apple={signInWithApple}>
          <ErrorBox error={error} />
        </SignInButtons>
      </div>
    </Screen>
  );
}
