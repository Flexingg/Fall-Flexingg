import { describe, expect, it } from 'vitest';
import {
  BG_HEX,
  buildPalette,
  contrast,
  DEFAULT_THEME,
  hexToOklch,
  MIN_TEXT_CONTRAST,
  oklchToHex,
  parseTheme,
  STORY_OFFSETS,
  THEME_PRESETS,
  fitChroma,
} from './theme.js';

const HEX = /^#[0-9a-f]{6}$/;
const allHexes = (vars: Record<string, string>) => Object.values(vars).filter((v) => HEX.test(v));

describe('colour maths', () => {
  it('round-trips through OKLCH', () => {
    for (const hex of ['#c6ff00', '#3987e5', '#ff6b4a', '#808080']) {
      const { L, C, h } = hexToOklch(hex);
      const back = oklchToHex(L, C, h);
      // Channel values may differ by 1 from rounding.
      const d = [1, 3, 5].map((i) =>
        Math.abs(parseInt(back.slice(i, i + 2), 16) - parseInt(hex.slice(i, i + 2), 16)),
      );
      expect(Math.max(...d)).toBeLessThanOrEqual(1);
    }
  });

  it('knows contrast: black on white is 21, same colour is 1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  it('lowers chroma to fit sRGB and never asks for more than wanted', () => {
    expect(fitChroma(0.5, 0.01, 30)).toBe(0.01);
    expect(fitChroma(0.9, 0.4, 260)).toBeLessThan(0.15);
  });
});

describe('buildPalette', () => {
  it('reproduces the original neon lime by default', () => {
    const p = buildPalette(DEFAULT_THEME);
    const want = hexToOklch('#c6ff00');
    const got = hexToOklch(p.accent);
    expect(Math.abs(want.L - got.L)).toBeLessThan(0.01);
    expect(Math.abs(want.C - got.C)).toBeLessThan(0.02);
    expect(Math.abs(want.h - got.h)).toBeLessThan(2);
    expect(p.ink).toBe(BG_HEX);
    // The wash is a dark olive like today's #1d2012.
    expect(hexToOklch(p.vars['--volt-wash']!).L).toBeCloseTo(hexToOklch('#1d2012').L, 1);
  });

  it('is deterministic', () => {
    const t = { hue: 213.7, chroma: 0.19 };
    expect(buildPalette(t)).toEqual(buildPalette({ ...t }));
  });

  it('every token is a valid sRGB hex (gamut-clamped) across the whole wheel', () => {
    for (let hue = 0; hue < 360; hue += 5) {
      for (const chroma of [0, 0.05, 0.15, 0.3, 0.4]) {
        const p = buildPalette({ hue, chroma });
        for (const v of allHexes(p.vars)) expect(v).toMatch(HEX);
        expect(p.vars['--volt-rgb']).toMatch(/^\d{1,3}, \d{1,3}, \d{1,3}$/);
      }
    }
  });

  it('keeps text readable on the app background and ink readable on every accent', () => {
    for (let hue = 0; hue < 360; hue += 3) {
      for (const chroma of [0.02, 0.12, 0.3, 0.4]) {
        const p = buildPalette({ hue, chroma });
        const v = p.vars;
        for (const k of ['--volt', '--volt-dim', '--ring-1', '--ring-2', '--ring-3']) {
          expect(contrast(v[k]!, BG_HEX), `${k} @ ${hue}/${chroma}`).toBeGreaterThanOrEqual(
            MIN_TEXT_CONTRAST,
          );
        }
        expect(contrast(v['--volt-ink']!, v['--volt']!)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        p.stories.forEach((s) => {
          expect(contrast(s.ink, s.bg)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
          expect(contrast(s.bg, BG_HEX)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        });
      }
    }
  });

  it('puts the review colours at the planned places on the wheel', () => {
    const p = buildPalette({ hue: 40, chroma: 0.3 });
    expect(p.stories).toHaveLength(STORY_OFFSETS.length);
    expect(p.stories[0]!.bg).toBe(p.accent);
    const hues = p.stories.map((s) => hexToOklch(s.bg).h);
    const diff = (a: number, b: number) => {
      const d = Math.abs(a - b) % 360;
      return Math.abs(Math.min(d, 360 - d) - 180);
    };
    // Complement is ~180 apart (rounding to 8-bit moves hue a little).
    expect(diff(hues[3]!, hues[0]!)).toBeLessThan(8);
  });

  it('different hues give different accents; graphite is nearly grey', () => {
    const accents = new Set(THEME_PRESETS.map((x) => buildPalette(x.pref).accent));
    expect(accents.size).toBe(THEME_PRESETS.length);
    const g = THEME_PRESETS.find((x) => x.key === 'graphite')!;
    expect(hexToOklch(buildPalette(g.pref).accent).C).toBeLessThan(0.04);
  });
});

describe('parseTheme', () => {
  it('accepts a good choice and rejects the rest', () => {
    expect(parseTheme({ hue: 10, chroma: 0.2 })).toEqual({ hue: 10, chroma: 0.2 });
    expect(parseTheme({ hue: 361, chroma: 0.2 })).toBeNull();
    expect(parseTheme({ hue: 10, chroma: 0.5 })).toBeNull();
    expect(parseTheme('#ff0000')).toBeNull();
    expect(parseTheme(null)).toBeNull();
  });
});
