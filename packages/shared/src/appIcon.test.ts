import { describe, expect, it } from 'vitest';
import { faviconSvg, nearestPresetKey, widgetPalette, withWidgetPalette } from './appIcon.js';
import { buildPalette, DEFAULT_THEME, THEME_PRESETS } from './theme.js';
import type { WidgetSnapshot } from './widget.js';

describe('nearestPresetKey', () => {
  it('maps every preset to itself', () => {
    for (const p of THEME_PRESETS) expect(nearestPresetKey(p.pref)).toBe(p.key);
  });
  it('picks the nearest hue, wrapping around the wheel', () => {
    expect(nearestPresetKey({ hue: 30, chroma: 0.3 })).toBe('orange'); // 25 from orange, 35 from pink (355)
    expect(nearestPresetKey({ hue: 5, chroma: 0.25 })).toBe('pink');
    expect(nearestPresetKey({ hue: 150, chroma: 0.3 })).toBe('volt');
    expect(nearestPresetKey({ hue: 225, chroma: 0.2 })).toBe('blue');
    expect(nearestPresetKey({ hue: 280, chroma: 0.3 })).toBe('violet');
  });
  it('is graphite for low chroma at any hue', () => {
    expect(nearestPresetKey({ hue: 124, chroma: 0.05 })).toBe('graphite');
    expect(nearestPresetKey({ hue: 0, chroma: 0 })).toBe('graphite');
    expect(nearestPresetKey({ hue: 124, chroma: 0.09 })).toBe('volt');
  });
});

describe('widget palette', () => {
  const snap = {
    updatedAt: '2026-01-01T00:00:00.000Z',
    date: '2026-01-01',
  } as unknown as WidgetSnapshot;

  it("the default theme is today's lime", () => {
    const p = widgetPalette(DEFAULT_THEME);
    expect(p.accent).toBe('#c6ff00');
    expect(p.ring1).toBe('#c6ff00');
    expect(p.accentInk).toBe('#0c0c0d');
  });
  it('carries only #rrggbb colours that match the app palette', () => {
    const blue = THEME_PRESETS.find((p) => p.key === 'blue')!.pref;
    const p = widgetPalette(blue);
    for (const v of Object.values(p)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
    const app = buildPalette(blue);
    expect(p.accent).toBe(app.accent);
    expect(p.ring2).toBe(app.vars['--ring-2']);
    expect(p.wash).toBe(app.vars['--volt-wash']);
  });
  it('rides along with the snapshot and changes with the theme (so the change gate re-sends)', () => {
    const a = withWidgetPalette(snap, DEFAULT_THEME);
    const b = withWidgetPalette(snap, { hue: 255, chroma: 0.3 });
    expect(a.date).toBe('2026-01-01');
    expect(a.palette).toBeTruthy();
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });
});

describe('faviconSvg', () => {
  it('uses the accent and ink', () => {
    const svg = faviconSvg('#8abdff', '#0c0c0d');
    expect(svg).toContain('fill="#8abdff"');
    expect(svg).toContain('fill="#0c0c0d"');
  });
});
