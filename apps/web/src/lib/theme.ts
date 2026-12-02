/**
 * The theme colour as a small store, like display.ts: what the account saved wins, then what this
 * browser remembers (the shared demo account can't save, so its choice lives only here).
 * `applyTheme` writes the palette (see packages/shared/src/theme.ts) onto :root as CSS custom
 * properties, so everything recolours at once with no reload, and caches the result in
 * localStorage so the inline script in index.html can paint the very first frame (and the launch
 * splash) in the chosen colour instead of flashing the default.
 */
import {
  buildPalette,
  BG_HEX,
  DEFAULT_THEME,
  faviconDataUrl,
  parseTheme,
  sameTheme,
  type Palette,
  type ThemePref,
  type UserSettings,
} from '@gauntlet/shared';
import { useSyncExternalStore } from 'react';

const PREF_KEY = 'gauntlet.theme';
/** The computed variables, for the inline script in index.html (it can't run the palette maths). */
const VARS_KEY = 'gauntlet.theme.vars';

function readLocal(): ThemePref | null {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw ? parseTheme(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Write the palette onto :root and keep the browser's theme colour in step. */
export function applyPalette(p: Palette, root: HTMLElement = document.documentElement) {
  for (const [k, v] of Object.entries(p.vars)) root.style.setProperty(k, v);
  // The status bar stays the dark app background (never neon); it is set so a stale value can't linger.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG_HEX);
}

/** The browser tab icon follows the accent (a data-URL SVG); the original file when it is the default. */
function applyFavicon(p: Palette, isDefault: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  if (!link.dataset.original) link.dataset.original = link.getAttribute('href') ?? '';
  link.setAttribute('href', isDefault ? link.dataset.original : faviconDataUrl(p.accent, p.ink));
}

let current: ThemePref = readLocal() ?? DEFAULT_THEME;
const listeners = new Set<() => void>();

function set(next: ThemePref, persistVars = true) {
  const changed = next.hue !== current.hue || next.chroma !== current.chroma;
  current = next;
  const palette = buildPalette(next);
  applyPalette(palette);
  applyFavicon(palette, sameTheme(next, DEFAULT_THEME));
  if (persistVars) {
    try {
      localStorage.setItem(VARS_KEY, JSON.stringify(palette.vars));
    } catch {
      /* private mode */
    }
  }
  if (changed) listeners.forEach((l) => l());
}

export const getTheme = (): ThemePref => current;

/** A choice made on this device (always remembered here; the caller saves it to the account). */
export function chooseTheme(pref: ThemePref) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(pref));
  } catch {
    /* private mode */
  }
  set(pref);
}

/** Back to the original colour; forgets the local choice. */
export function resetTheme() {
  try {
    localStorage.removeItem(PREF_KEY);
    localStorage.removeItem(VARS_KEY);
  } catch {
    /* private mode */
  }
  set(DEFAULT_THEME, false);
}

/** After sign-in or a settings change: the account's saved colour wins over this browser's. */
export function applyAccountTheme(
  settings: Partial<Pick<UserSettings, 'theme'>> | null | undefined,
) {
  const saved = settings?.theme ? parseTheme(settings.theme) : null;
  if (saved) {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(saved));
    } catch {
      /* private mode */
    }
    set(saved);
  }
}

/** The accent as a hex string, for canvas and standalone SVG, which can't read CSS variables. */
export const accentHex = (): string => buildPalette(current).accent;

/** Re-renders a component whenever the theme changes. */
export function useTheme(): ThemePref {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getTheme,
    getTheme,
  );
}

/** First paint: make sure :root carries the variables (the inline script usually did already). */
export function initTheme() {
  set(current, true);
}
