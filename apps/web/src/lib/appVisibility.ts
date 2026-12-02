/**
 * Marks the page while the app is in the background (`<html data-app-hidden>`), so CSS can pause
 * animations (styles/droid.css). A WebView that is still alive behind the lock screen otherwise
 * keeps painting any infinite animation.
 */
import { App as CapApp } from '@capacitor/app';
import { isNative } from './platform';

export function installAppVisibility(): void {
  const root = document.documentElement;
  const set = (hidden: boolean) => {
    if (hidden) root.setAttribute('data-app-hidden', '');
    else root.removeAttribute('data-app-hidden');
  };
  document.addEventListener('visibilitychange', () => set(document.visibilityState === 'hidden'));
  if (isNative) void CapApp.addListener('appStateChange', ({ isActive }) => set(!isActive));
}
