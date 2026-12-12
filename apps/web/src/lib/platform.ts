import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform();
export const isAndroid = isNative && platform === 'android';
export const isIos = isNative && platform === 'ios';
/** Where this phone keeps health data. */
export const HEALTH_APP = isIos ? 'Apple Health' : 'Health Connect';
export const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** The device's own locale (for first guesses at units, clock and number format). */
export const deviceLocale = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
/** Where the web app and invite links live. */
export const WEB_ORIGIN = 'https://gauntlet.cor925.com';
