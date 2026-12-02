/**
 * Hands the Android home-screen widget and the Wear OS tile their numbers. Native code keeps the
 * latest snapshot and redraws; nothing happens off Android.
 */
import { registerPlugin } from '@capacitor/core';
import type { WidgetSnapshot } from '@gauntlet/shared';
import { createChangeGate, debounced } from './changeGate';
import { isNative } from './platform';

interface GauntletWidgetPlugin {
  /** Stores the JSON, redraws every widget and sends it to a paired watch. */
  publish(options: { json: string }): Promise<void>;
}

const GauntletWidget = registerPlugin<GauntletWidgetPlugin>('GauntletWidget');

/** Even unchanged numbers are re-sent this often so the widget's "Updated" time stays honest. */
const REFRESH_MS = 20 * 60_000;
/** Refreshes that arrive together (a sync's follow-up looks) become one send. */
const QUIET_MS = 1500;

const gate = createChangeGate(REFRESH_MS);
let latest: WidgetSnapshot | null = null;

const flush = debounced(() => {
  const snapshot = latest;
  if (!snapshot) return;
  const { updatedAt: _ignored, ...rest } = snapshot;
  const key = JSON.stringify(rest);
  if (!gate.shouldSend(key)) return;
  GauntletWidget.publish({ json: JSON.stringify(snapshot) })
    .then(() => gate.sent(key))
    .catch(() => undefined);
}, QUIET_MS);

/** Queues the numbers for the widget; sends only if they changed (updatedAt aside), after a quiet moment. */
export async function publishWidget(snapshot: WidgetSnapshot): Promise<void> {
  if (!isNative) return;
  latest = snapshot;
  flush();
}
