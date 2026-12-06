import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ErrorBox } from '../components/ui';
import { useAuth } from '../lib/auth';
import { COR925_URLS } from '../lib/cor925/config';

/**
 * Google Play / Apple App Store welcome screen for Gauntlet (`com.cor925.gauntlet`).
 * Sign-in is optional: local Today, Trends, and Health Connect sync work immediately without
 * an account; signing in with Cor925 (Google) unlocks Friends, Private Challenges, and Salt sync.
 */
export function StoreLoginPage() {
  const { loginCor925Google, loginCor925Local, notice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = (location.state as { next?: string } | null)?.next ?? '/';
  const [busy, setBusy] = useState<'google' | 'local' | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function handleGoogle() {
    setBusy('google');
    setError(null);
    try {
      await loginCor925Google();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  async function handleLocal() {
    setBusy('local');
    setError(null);
    try {
      await loginCor925Local();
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
        <p className="muted" style={{ marginTop: 6, fontSize: 15, lineHeight: 1.45 }}>
          Private fitness challenges with your crew. Raw health data stays on your device — only the
          daily scores for challenges you join are ever shared.
        </p>
      </div>

      <div className="stack">
        {notice && <div className="notice">{notice}</div>}
        <ErrorBox error={error} />

        <button
          type="button"
          className="btn primary"
          disabled={busy !== null}
          onClick={handleGoogle}
        >
          {busy === 'google' ? 'Signing in…' : 'Sign in with Google (Cor925)'}
        </button>

        <button
          type="button"
          className="btn ghost"
          disabled={busy !== null}
          onClick={handleLocal}
        >
          {busy === 'local' ? 'Starting…' : 'Continue on this device (no account)'}
        </button>

        <p className="muted" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 8 }}>
          Sign-in is optional. Today, Trends, and Health Connect work locally without an account.
          Sign in with your Cor925 account any time to add friends, join private challenges, or sync
          nutrition and fasting from Salt.
        </p>
      </div>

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
