/**
 * What the native Android side needs from the theme colour: the colours the home-screen widget
 * paints with, which of the launcher icons (one manifest alias per preset) is closest to a choice,
 * and the browser tab icon. Pure functions on top of theme.ts, shared so the web app and tests
 * agree. The Android code never does colour maths: it is only ever handed finished hex colours.
 */
import { buildPalette, THEME_PRESETS, type ThemePref } from './theme.js';
import type { WidgetSnapshot } from './widget.js';

/** Colours the widget draws with (#rrggbb). Missing on older apps, so native keeps lime defaults. */
export interface WidgetPalette {
  accent: string;
  /** Readable text on the accent. */
  accentInk: string;
  ring1: string;
  ring2: string;
  ring3: string;
  /** The dim tinted surface: ring tracks. */
  wash: string;
}

export function widgetPalette(pref: ThemePref): WidgetPalette {
  const p = buildPalette(pref);
  const v = p.vars;
  return {
    accent: p.accent,
    accentInk: p.ink,
    ring1: v['--ring-1']!,
    ring2: v['--ring-2']!,
    ring3: v['--ring-3']!,
    wash: v['--volt-wash']!,
  };
}

/** The widget snapshot plus the palette; this is exactly what gets sent over the bridge. */
export function withWidgetPalette(
  snapshot: WidgetSnapshot,
  pref: ThemePref,
): WidgetSnapshot & { palette: WidgetPalette } {
  return { ...snapshot, palette: widgetPalette(pref) };
}

/** Below this chroma the choice reads as grey, so the Graphite icon is the closest. */
export const GRAPHITE_MAX_CHROMA = 0.08;

const hueGap = (a: number, b: number) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
};

/** Key of the preset (and so launcher icon) closest to a choice: Graphite when nearly grey, else by hue. */
export function nearestPresetKey(pref: ThemePref): string {
  if (pref.chroma < GRAPHITE_MAX_CHROMA) return 'graphite';
  let best = THEME_PRESETS[0]!;
  let bestGap = Infinity;
  for (const p of THEME_PRESETS) {
    if (p.key === 'graphite') continue;
    const gap = hueGap(pref.hue, p.pref.hue);
    if (gap < bestGap) {
      best = p;
      bestGap = gap;
    }
  }
  return best.key;
}

/** The app's mark (two chevrons) as a standalone SVG in the accent, for the browser tab icon. */
export function faviconSvg(accent: string, ink: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">` +
    `<rect width="1024" height="1024" rx="230" fill="${accent}"/>` +
    `<path d="M192 640 L512 330 L832 640 L832 790 L512 480 L192 790Z" fill="${ink}"/>` +
    `<path d="M192 420 L512 110 L832 420 L832 530 L512 220 L192 530Z" fill="${ink}" opacity=".35"/></svg>`
  );
}

export const faviconDataUrl = (accent: string, ink: string) =>
  `data:image/svg+xml,${encodeURIComponent(faviconSvg(accent, ink))}`;
