import { useEffect, useState } from 'react';
import {
  backgroundPrefs,
  GauntletBackground,
  hasBackgroundJob,
  setBackgroundPref,
  type HealthBackground,
} from '../lib/background';
import { ErrorBox, Toggle } from './ui';

/**
 * Android: let the background job raise your step, distance, calorie and floor numbers in running
 * challenges while Gauntlet is closed, so friends see where you stand without waiting for you.
 */
export function BackgroundSyncCard({ cloud }: { cloud: boolean }) {
  const [on, setOn] = useState(false);
  const [health, setHealth] = useState<HealthBackground | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!hasBackgroundJob) return;
    void (async () => {
      const prefs = await backgroundPrefs();
      const s = await GauntletBackground.status().catch(() => null);
      setHealth(s?.healthBackground ?? 'unavailable');
      setOn(prefs.healthSync && s?.healthBackground === 'granted');
    })();
  }, []);

  if (!hasBackgroundJob || !cloud || health == null) return null;

  async function change(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (next && health !== 'granted') {
        const { granted } = await GauntletBackground.requestHealthBackground();
        if (!granted) {
          setError(new Error('Health Connect did not allow reading in the background.'));
          return;
        }
        setHealth('granted');
      }
      await setBackgroundPref('backgroundSync', next);
      setOn(next);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="list" style={{ marginTop: 10 }}>
      <div className="item">
        <div className="grow">
          <div className="t">Keep challenges fresh</div>
          <small>
            {health === 'unavailable'
              ? 'This phone’s Health Connect can’t read in the background yet. Scores update when you open Gauntlet.'
              : 'About every 30 minutes, even with Gauntlet closed, your steps, distance, calories and floors go to the challenges you’re in. Nothing else is read.'}
          </small>
          <ErrorBox error={error} />
        </div>
        {busy ? (
          <span className="spinner" />
        ) : (
          <Toggle
            checked={on}
            disabled={health === 'unavailable'}
            onChange={change}
            label="Keep challenges fresh"
          />
        )}
      </div>
    </div>
  );
}
