import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ErrorBox } from '../components/ui';
import { useAuth } from '../lib/auth';
import { COR925_URLS } from '../lib/cor925/config';
import { platform } from '../lib/platform';

type Busy = 'google' | 'apple' | 'local' | null;

/**
 * The welcome screen. An account is optional: Today, Trends and Health Connect / Apple Health work
 * on the phone without one. A Cor925 account adds friends and challenges.
 */
export function LoginPage() {
  const { signInWithGoogle, signInWithApple, continueWithoutAccount, notice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = (location.state as { next?: string } | null)?.next ?? '/';
  // Arrived from an invite link: say so, and skip the no-account option (joining needs one).
  const invited = next.startsWith('/j/');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);

  async function run(which: Exclude<Busy, null>, fn: () => Promise<void>) {
    setBusy(which);
    setError(null);
    try {
      await fn();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main
      className="screen no-tabs"
      style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}
    >
      <div style={{ marginTop: '12vh', marginBottom: 28 }}>
        <img src="/icons/favicon.svg" width={64} height={64} alt="" style={{ borderRadius: 16 }} />
        <h1 style={{ fontSize: 40, fontWeight: 900, letterSpacing: '-0.03em', marginTop: 18 }}>
          Gauntlet
        </h1>
        {invited ? (
          <p className="muted" style={{ marginTop: 6, fontSize: 15, lineHeight: 1.45 }}>
            <b style={{ color: 'var(--text)' }}>You've been challenged.</b> Sign in to see the
            challenge and join. It takes a few seconds; your health data stays on your phone.
          </p>
        ) : (
          <p className="muted" style={{ marginTop: 6, fontSize: 15, lineHeight: 1.45 }}>
            Fitness challenges with your friends, whatever watch or app they use. Your health data
            stays on your phone: only the daily scores for challenges you join are shared.
          </p>
        )}
      </div>

      <SignInButtons busy={busy} run={run} google={signInWithGoogle} apple={signInWithApple}>
        {notice && <div className="notice">{notice}</div>}
        <ErrorBox error={error} />
      </SignInButtons>

      {!invited && (
        <>
          <button
            type="button"
            className="btn ghost"
            style={{ marginTop: 10 }}
            disabled={busy !== null}
            onClick={() => run('local', () => continueWithoutAccount())}
          >
            {busy === 'local' ? 'Starting…' : 'Try it without an account'}
          </button>
          <p className="muted" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 8 }}>
            Without an account you can see your own numbers and trends. Sign in any time to add
            friends and start challenges.
          </p>
        </>
      )}

      <p
        className="muted"
        style={{ marginTop: 'auto', paddingTop: 28, textAlign: 'center', fontSize: 12 }}
      >
        <a href={COR925_URLS.privacy} target="_blank" rel="noreferrer">
          Privacy Policy
        </a>
        {' · '}
        <a href={COR925_URLS.deleteAccount} target="_blank" rel="noreferrer">
          Delete Account
        </a>
      </p>
    </main>
  );
}

/** Google and Apple buttons. Apple goes first on iPhone, as Apple's review guidelines expect. */
export function SignInButtons({
  busy,
  run,
  google,
  apple,
  children,
}: {
  busy: Busy;
  run: (which: 'google' | 'apple', fn: () => Promise<void>) => void;
  google: () => Promise<void>;
  apple: () => Promise<void>;
  children?: React.ReactNode;
}) {
  const g = (
    <button
      key="g"
      type="button"
      className="btn primary"
      disabled={busy !== null}
      onClick={() => run('google', google)}
    >
      {busy === 'google' ? 'Signing in…' : 'Continue with Google'}
    </button>
  );
  const a = (
    <button
      key="a"
      type="button"
      className={platform === 'ios' ? 'btn primary' : 'btn secondary'}
      disabled={busy !== null}
      onClick={() => run('apple', apple)}
    >
      {busy === 'apple' ? 'Signing in…' : 'Continue with Apple'}
    </button>
  );
  // Android: Sign in with Apple needs a web redirect; it is offered on iPhone and the web.
  const buttons = platform === 'ios' ? [a, g] : platform === 'android' ? [g] : [g, a];
  return (
    <div className="stack">
      {children}
      {buttons}
    </div>
  );
}
