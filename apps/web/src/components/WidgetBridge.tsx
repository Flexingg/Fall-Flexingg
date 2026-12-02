import { buildWidgetSnapshot } from '@gauntlet/shared';
import { useEffect } from 'react';
import { useAuth } from '../lib/auth';
import { useDisplay } from '../lib/display';
import { isNative } from '../lib/platform';
import { useToday } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { publishWidget } from '../lib/widget';

/**
 * Android only: keeps the home-screen widget and the watch tile in step with Today (server or
 * direct mode). Renders nothing; Today's own query refreshes every minute while the app is open.
 */
export function WidgetBridge() {
  const { status } = useAuth();
  const enabled = isNative && status === 'signedIn';
  const today = useToday(enabled);
  const data = today.data;
  const display = useDisplay();
  // A new theme colour re-publishes (the widget's palette travels with the snapshot).
  const theme = useTheme();
  useEffect(() => {
    if (!enabled || !data) return;
    publishWidget(buildWidgetSnapshot(data, new Date(), display)).catch(() => undefined);
  }, [enabled, data, display, theme]);
  return null;
}
