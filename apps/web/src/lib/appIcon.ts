/**
 * The Android launcher icon, one per theme preset (manifest activity-aliases, switched by
 * AppIconPlugin.java). Switching can make some launchers restart or move the home-screen icon, so
 * nothing here runs by itself: ThemeSettings calls `setAppIcon` only when the person confirms.
 */
import { registerPlugin } from '@capacitor/core';
import { isNative, platform } from './platform';

interface AppIconPlugin {
  getIcon(): Promise<{ key: string }>;
  setIcon(options: { key: string }): Promise<{ key: string }>;
}

const AppIcon = registerPlugin<AppIconPlugin>('AppIcon');

/** Only the Android app has launcher aliases. */
export const appIconSupported = isNative && platform === 'android';

/** The preset key of the icon showing now, or null when it can't be read. */
export async function getAppIcon(): Promise<string | null> {
  if (!appIconSupported) return null;
  try {
    return (await AppIcon.getIcon()).key;
  } catch {
    return null;
  }
}

/** Switch to the icon for a preset key; resolves with the key now showing. Rejects on failure. */
export async function setAppIcon(key: string): Promise<string> {
  return (await AppIcon.setIcon({ key })).key;
}
