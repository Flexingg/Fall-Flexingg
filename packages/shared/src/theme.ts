/**
 * The app's accent colour as one choice (a hue on the colour wheel plus how vivid it is) and every
 * other colour worked out from it by formulas, so changing the choice recolours the whole app.
 *
 * Maths is OKLCH (a colour space where equal steps look equal): lightness L 0..1, chroma C (how
 * vivid), hue h in degrees. Each colour is made in OKLCH, then pulled into the sRGB gamut by
 * lowering its chroma until it fits, so it never clips to a muddy neighbour. Text colours are
 * checked by WCAG contrast ratio (>= 4.5:1 against the app background and for ink on the accent).
 * Pure functions, no dependencies: the API validates the same shape, the web app turns the result
 * into CSS custom properties (see apps/web/src/lib/theme.ts).
 */
import { z } from 'zod';

/** The person's choice. Chroma is a ceiling: the colour is as vivid as sRGB allows up to it. */
export interface ThemePref {
  /** 0..360 degrees around the wheel. */
  hue: number;
  /** 0..0.4. Around 0.25 is full neon; near 0 is graphite. */
  chroma: number;
}

export const themePrefSchema = z.object({
  hue: z.number().min(0).max(360),
  chroma: z.number().min(0).max(0.4),
});

/** Today's neon lime, #c6ff00, in OKLCH (hue 124.4 deg, chroma 0.231, lightness 0.927; a chroma ceiling of 0.3 means "as vivid as sRGB allows"). */
export const DEFAULT_THEME: ThemePref = { hue: 124.4, chroma: 0.3 };

/** The app background, which text colours are checked against. */
export const BG_HEX = '#0c0c0d';
export const MIN_TEXT_CONTRAST = 4.5;

export interface ThemePreset {
  key: string;
  label: string;
  pref: ThemePref;
}

export const THEME_PRESETS: ThemePreset[] = [
  { key: 'volt', label: 'Volt', pref: DEFAULT_THEME },
  { key: 'blue', label: 'Blue', pref: { hue: 255, chroma: 0.3 } },
  { key: 'teal', label: 'Teal', pref: { hue: 185, chroma: 0.3 } },
  { key: 'orange', label: 'Orange', pref: { hue: 55, chroma: 0.3 } },
  { key: 'pink', label: 'Pink', pref: { hue: 355, chroma: 0.3 } },
  { key: 'violet', label: 'Violet', pref: { hue: 295, chroma: 0.3 } },
  { key: 'graphite', label: 'Graphite', pref: { hue: 260, chroma: 0.02 } },
];

// ---------- colour maths ----------

type Rgb = [number, number, number];

const norm = (h: number) => ((h % 360) + 360) % 360;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** OKLCH to linear sRGB (may fall outside 0..1 when out of gamut). */
function oklchToLinear(L: number, C: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const EPS = 1e-6;
const inGamut = ([r, g, b]: Rgb) => [r, g, b].every((v) => v >= -EPS && v <= 1 + EPS);

/** The most chroma (up to `want`) that still fits sRGB at this lightness and hue. */
export function fitChroma(L: number, want: number, h: number): number {
  if (inGamut(oklchToLinear(L, want, h))) return want;
  let lo = 0;
  let hi = want;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToLinear(L, mid, h))) lo = mid;
    else hi = mid;
  }
  return lo;
}

const encode = (v: number) => {
  const c = clamp01(v);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
};
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

const toByte = (v: number) => Math.round(encode(v) * 255);

/** A colour as 0..255 channels, with chroma lowered to fit sRGB. */
export function oklchToRgb(L: number, C: number, h: number): Rgb {
  const lin = oklchToLinear(L, fitChroma(L, C, norm(h)), norm(h));
  return [toByte(lin[0]), toByte(lin[1]), toByte(lin[2])];
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');
export const rgbToHex = ([r, g, b]: Rgb) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export function oklchToHex(L: number, C: number, h: number): string {
  return rgbToHex(oklchToRgb(L, C, h));
}

export function hexToRgb(hex: string): Rgb {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** sRGB hex to OKLCH (for the maths and tests; the app starts from hue and chroma). */
export function hexToOklch(hex: string): { L: number; C: number; h: number } {
  const [r, g, b] = hexToRgb(hex).map((v) => decode(v / 255)) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(a, bb), h: norm((Math.atan2(bb, a) * 180) / Math.PI) };
}

/** WCAG relative luminance and contrast ratio (1..21). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => decode(v / 255)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Dark ink or white, whichever reads better on `bg` (always >= 4.5:1 for the colours made here). */
export function inkOn(bg: string): string {
  return contrast(BG_HEX, bg) >= contrast('#ffffff', bg) ? BG_HEX : '#ffffff';
}

// ---------- the palette ----------

/**
 * Lightness of a vivid colour at a hue: yellow-greens glow brightest (L 0.93, today's lime) and
 * blues and violets sit lower (0.76) so they keep their colour instead of washing out to pastel.
 */
const YELLOW_HUE = 124.4;
export function vividLightness(h: number): number {
  const w = 0.5 + 0.5 * Math.cos(((norm(h) - YELLOW_HUE) * Math.PI) / 180);
  return 0.76 + 0.1668 * w;
}

/** Hue offsets for the review stories: the accent, then triadic and complementary neighbours. */
export const STORY_OFFSETS = [0, 120, 240, 180] as const;

export interface Palette {
  /** CSS custom properties, name (with leading --) to value. */
  vars: Record<string, string>;
  accent: string;
  ink: string;
  /** Story colours (background + readable ink), in STORY_OFFSETS order. */
  stories: { bg: string; ink: string }[];
}

/** Every colour in the app that follows the theme, worked out from the one choice. */
export function buildPalette(pref: ThemePref): Palette {
  const h = norm(pref.hue);
  const C = Math.min(0.4, Math.max(0, pref.chroma));
  const L = vividLightness(h);
  const accent = oklchToHex(L, C, h);
  const ink = inkOn(accent);
  const dim = oklchToHex(Math.max(0.62, L - 0.24), C * 0.67, h);
  const wash = oklchToHex(0.245, Math.min(0.04, C * 0.13), h);
  const deep = oklchToHex(0.21, Math.min(0.045, C * 0.15), h);
  const [r, g, b] = hexToRgb(accent);

  const stories = STORY_OFFSETS.map((off) => {
    const sh = norm(h + off);
    const bg = oklchToHex(vividLightness(sh), C, sh);
    return { bg, ink: inkOn(bg) };
  });
  const vars: Record<string, string> = {
    '--volt': accent,
    '--volt-ink': ink,
    '--volt-wash': wash,
    '--volt-dim': dim,
    '--volt-deep': deep,
    '--volt-rgb': `${r}, ${g}, ${b}`,
    // The rings: the accent, then two near-neutrals carrying a hint of it (today's white and grey).
    '--ring-1': accent,
    '--ring-2': oklchToHex(0.96, Math.min(0.012, C * 0.05), h),
    '--ring-3': oklchToHex(0.64, Math.min(0.015, C * 0.06), h),
  };
  stories.forEach((s, i) => {
    vars[`--story-${i}`] = s.bg;
    vars[`--story-${i}-ink`] = s.ink;
  });
  return { vars, accent, ink, stories };
}

/** Whether a value is a usable choice (used on anything read back from storage). */
export function parseTheme(v: unknown): ThemePref | null {
  const r = themePrefSchema.safeParse(v);
  return r.success ? r.data : null;
}

/** Two choices are the same colour for every practical purpose. */
export const sameTheme = (a: ThemePref, b: ThemePref) =>
  Math.abs(norm(a.hue) - norm(b.hue)) < 0.5 && Math.abs(a.chroma - b.chroma) < 0.005;
