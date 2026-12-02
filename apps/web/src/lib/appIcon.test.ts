// Guards the hand-off to Android that CI's compiler can't check: the generated launcher-icon colours
// match the palette formulas, and the manifest has exactly the aliases AppIconPlugin switches.
import { buildPalette, THEME_PRESETS } from '@gauntlet/shared';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const main = join(__dirname, '../../android/app/src/main');
const read = (rel: string) => readFileSync(join(main, rel), 'utf8');
const cap = (k: string) => k[0]!.toUpperCase() + k.slice(1);

describe('launcher icons', () => {
  it('background colours are each preset accent', () => {
    const xml = read('res/values/app_icon_colors.xml');
    for (const p of THEME_PRESETS)
      expect(xml).toContain(
        `<color name="ic_launcher_bg_${p.key}">${buildPalette(p.pref).accent.toUpperCase()}</color>`,
      );
  });

  it('every preset has an adaptive icon (and round) with a monochrome layer', () => {
    for (const p of THEME_PRESETS) {
      const name = p.key === 'volt' ? 'ic_launcher' : `ic_launcher_${p.key}`;
      for (const f of [`${name}.xml`, `${name}_round.xml`]) {
        const xml = read(`res/mipmap-anydpi-v26/${f}`);
        expect(xml).toContain(`@color/ic_launcher_bg_${p.key}`);
        expect(xml).toContain('<monochrome');
      }
    }
  });

  it('the manifest has one launcher alias per preset, only volt enabled, and MainActivity is not a launcher', () => {
    const manifest = read('AndroidManifest.xml');
    const aliases = manifest.split('<activity-alias').slice(1);
    for (const p of THEME_PRESETS) {
      const a = aliases.find((x) => x.includes(`android:name=".Launcher${cap(p.key)}"`));
      expect(a, p.key).toBeTruthy();
      expect(a).toContain(`android:enabled="${p.key === 'volt'}"`);
      expect(a).toContain('android:exported="true"');
      expect(a).toContain('android:targetActivity=".MainActivity"');
      expect(a).toContain('android.intent.category.LAUNCHER');
      expect(a).toContain('android.app.shortcuts');
    }
    const activity = manifest.split('</activity>')[0]!;
    expect(activity).toContain('android:name=".MainActivity"');
    expect(activity).not.toContain('category.LAUNCHER" />');
    expect(manifest.match(/category\.LAUNCHER/g)).toHaveLength(THEME_PRESETS.length);
  });

  it('AppIconPlugin knows exactly the preset keys, in order', () => {
    const java = readFileSync(join(main, 'java/cc/randalls/gauntlet/AppIconPlugin.java'), 'utf8');
    const keys = /KEYS = \{([^}]*)\}/
      .exec(java)![1]!
      .match(/"(\w+)"/g)!
      .map((s) => s.slice(1, -1));
    expect(keys).toEqual(THEME_PRESETS.map((p) => p.key));
  });
});
