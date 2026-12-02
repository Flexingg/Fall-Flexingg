import type { MeUser } from '@gauntlet/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, type Harness } from './notifyHarness.js';

let h: Harness;
beforeAll(async () => {
  h = await setup(['ann', 'ben']);
});
afterAll(() => h.close());

describe('theme colour setting', () => {
  it('starts unset, saves per person, keeps other settings and can be reset', async () => {
    expect((await h.call<MeUser>('ann', 'GET', '/api/me')).settings.theme ?? null).toBeNull();

    await h.call('ann', 'PATCH', '/api/me', { settings: { units: 'imperial' } });
    const saved = await h.call<MeUser>('ann', 'PATCH', '/api/me', {
      settings: { theme: { hue: 255, chroma: 0.3 } },
    });
    expect(saved.settings.theme).toEqual({ hue: 255, chroma: 0.3 });
    expect(saved.settings.units).toBe('imperial');

    // Read back on a fresh request, and other people are untouched.
    expect((await h.call<MeUser>('ann', 'GET', '/api/me')).settings.theme).toEqual({
      hue: 255,
      chroma: 0.3,
    });
    expect((await h.call<MeUser>('ben', 'GET', '/api/me')).settings.theme ?? null).toBeNull();

    // Saving something else leaves the colour alone; null puts the original back.
    const other = await h.call<MeUser>('ann', 'PATCH', '/api/me', { settings: { clock: '24h' } });
    expect(other.settings.theme).toEqual({ hue: 255, chroma: 0.3 });
    const reset = await h.call<MeUser>('ann', 'PATCH', '/api/me', { settings: { theme: null } });
    expect(reset.settings.theme ?? null).toBeNull();
  });

  it('rejects values that are not a colour', async () => {
    for (const theme of [
      { hue: 400, chroma: 0.2 },
      { hue: 10, chroma: 0.9 },
      { hue: 'red', chroma: 0.2 },
      '#c6ff00',
      { hue: 10 },
    ]) {
      const bad = await h.raw('ann', 'PATCH', '/api/me', { settings: { theme } });
      expect(bad.statusCode).toBe(400);
    }
  });
});
