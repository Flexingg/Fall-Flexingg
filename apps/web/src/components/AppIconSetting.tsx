import { nearestPresetKey, THEME_PRESETS } from '@gauntlet/shared';
import { useEffect, useState } from 'react';
import { appIconSupported, getAppIcon, setAppIcon } from '../lib/appIcon';
import { useTheme } from '../lib/theme';
import { toast } from './ui';

/**
 * Android only. The launcher icon can't be recoloured freely, so there is one icon per preset; the
 * button offers the one closest to the chosen colour and only switches when tapped (some phones
 * briefly restart the launcher or move the home-screen icon when it changes).
 */
export function AppIconSetting() {
  const theme = useTheme();
  const [showing, setShowing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (appIconSupported) void getAppIcon().then(setShowing);
  }, []);
  if (!appIconSupported || !showing) return null;

  const want = nearestPresetKey(theme);
  const label = (key: string) => THEME_PRESETS.find((p) => p.key === key)?.label ?? key;
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="app-icon-setting">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span>App icon</span>
        <small className="muted">{label(showing)}</small>
      </div>
      <button
        type="button"
        className="btn secondary sm"
        disabled={busy || want === showing}
        onClick={async () => {
          setBusy(true);
          try {
            setShowing(await setAppIcon(want));
          } catch {
            toast('Could not change the app icon');
          } finally {
            setBusy(false);
          }
        }}
      >
        {want === showing ? `Icon matches (${label(want)})` : `Switch to the ${label(want)} icon`}
      </button>
      <small className="muted">
        Some phones briefly restart the launcher or move the icon on your home screen when it
        changes.
      </small>
    </div>
  );
}
