import type { MeUser } from '@gauntlet/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { HealthAccess } from '../components/HealthAccess';
import { HistoryImport } from '../components/HistoryImport';
import { Icon } from '../components/Icon';
import { ErrorBox, Header, Screen, toast, Toggle } from '../components/ui';
import { useAuth } from '../lib/auth';
import { healthAvailable, requestHealthAccess, syncHealthConnect } from '../lib/health';
import { isNative, platform } from '../lib/platform';
import { useToday } from '../lib/queries';
import { SyncNowCard } from '../components/SyncNowCard';
import { BackgroundSyncCard } from '../components/BackgroundSyncCard';
import { updateSettings } from '../lib/session';

/** Where your numbers come from: Health Connect (Android) or Apple Health (iPhone), read on the phone. */
export function SourcesPage() {
  const today = useToday();
  const { user, setUser, mode } = useAuth();
  const [error, setError] = useState<unknown>(null);
  const [hc, setHc] = useState<{ available: boolean; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const name = platform === 'ios' ? 'Apple Health' : 'Health Connect';

  useEffect(() => {
    healthAvailable().then(setHc);
  }, []);

  async function save(settings: Partial<MeUser['settings']>) {
    try {
      setUser(await updateSettings(settings));
    } catch (err) {
      setError(err);
    }
  }

  async function toggleHealth(on: boolean) {
    setError(null);
    if (!on) return save({ healthConnectSync: false });
    setBusy(true);
    try {
      if (!(await requestHealthAccess())) {
        setError(new Error(`${name} access was not granted. Allow at least Steps.`));
        return;
      }
      await save({ healthConnectSync: true });
      const n = await syncHealthConnect({ days: 30 });
      toast(n ? `Read ${n} records from ${name}` : `Connected to ${name}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title="Data sources" back="/me" />
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.45, margin: '-4px 0 14px' }}>
        Gauntlet reads what your watch, phone and fitness apps save to {name}. Garmin, Fitbit,
        Samsung, Oura, Strava and most others can write there: turn that on in their app.
      </p>
      <ErrorBox error={error} />

      <div className="lbl">On this phone</div>
      <div className="list" id="health-connect">
        <div className="item">
          <div
            className="av"
            style={{ borderRadius: 12, width: 42, height: 42, color: 'var(--volt)', fontSize: 14 }}
          >
            <Icon name="pulse" size={20} />
          </div>
          <div className="grow">
            <div className="t">{name}</div>
            <small>
              {isNative
                ? hc?.available === false
                  ? (hc.reason ?? 'Not available on this device')
                  : 'Activity, body, heart, sleep and more'
                : 'Open Gauntlet on your phone to connect it'}
            </small>
          </div>
          {busy ? (
            <span className="spinner" />
          ) : (
            <Toggle
              checked={!!user?.settings.healthConnectSync}
              disabled={!isNative || hc?.available === false}
              onChange={toggleHealth}
              label={`Read ${name}`}
            />
          )}
        </div>
        {isNative && user?.settings.healthConnectSync && <HealthAccess />}
      </div>

      {isNative && <SyncNowCard lastSyncedAt={today.data?.lastSyncedAt} />}
      {isNative && user?.settings.healthConnectSync && (
        <BackgroundSyncCard cloud={mode === 'cloud'} />
      )}

      {isNative && platform === 'android' && (
        <div className="list" style={{ marginTop: 10 }}>
          <Link to="/sources/phone-apps" className="item" data-testid="phone-apps-link">
            <div className="grow">
              <div className="t">Choose which apps count</div>
              <small>When Fitbit, Garmin and others all write steps to Health Connect</small>
            </div>
            <Icon name="chevron" size={18} />
          </Link>
        </div>
      )}

      {isNative && <HistoryImport />}

      <div className="lbl">Privacy</div>
      <div className="card stack" style={{ gap: 8 }}>
        <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>
          Your health data stays on this phone. Gauntlet never uploads your workouts, sleep, heart
          rate or weight.
        </p>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, margin: 0 }}>
          For each challenge you join, only your daily score for that challenge&apos;s metric is
          shared with the people in it (for example, 9,412 steps on Tuesday).
        </p>
      </div>
    </Screen>
  );
}
