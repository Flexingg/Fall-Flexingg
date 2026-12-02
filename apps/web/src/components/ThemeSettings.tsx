import {
  buildPalette,
  DEFAULT_THEME,
  oklchToHex,
  sameTheme,
  THEME_PRESETS,
  vividLightness,
  type ThemePref,
} from '@gauntlet/shared';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useAuth } from '../lib/auth';
import { updateSettings } from '../lib/session';
import { chooseTheme, resetTheme, useTheme } from '../lib/theme';
import { AppIconSetting } from './AppIconSetting';
import { Rings } from './Rings';
import { toast } from './ui';
import '../styles/theme.css';

/**
 * "Theme colour": a colour wheel for the one main colour, a vividness slider, a few presets and a
 * live preview. Every other accent in the app is worked out from this choice (see
 * packages/shared/src/theme.ts), so choices apply at once and are saved to the account after the
 * finger lifts. The shared demo account can't save, so its choice stays in this browser.
 */

const norm = (h: number) => ((h % 360) + 360) % 360;
const WHEEL_SIZE = 216;
const SAVE_DELAY_MS = 500;

/** The wheel's ring: one stop every 15 degrees, each in the colour the accent would really be. */
function wheelGradient(chroma: number): string {
  const stops: string[] = [];
  for (let h = 0; h <= 360; h += 15)
    stops.push(`${oklchToHex(vividLightness(h), chroma, h)} ${h}deg`);
  return `conic-gradient(from 0deg, ${stops.join(', ')})`;
}

export function ThemeSettings() {
  const { user, setUser } = useAuth();
  const theme = useTheme();
  const wheel = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(theme);
  latest.current = theme;
  const palette = useMemo(() => buildPalette(theme), [theme]);

  const save = useCallback(
    async (pref: ThemePref | null) => {
      if (!user || user.demo) return;
      try {
        setUser(await updateSettings({ theme: pref }));
      } catch {
        toast('Could not save that');
      }
    },
    [user, setUser],
  );
  const saveSoon = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(latest.current), SAVE_DELAY_MS);
  }, [save]);
  useEffect(() => () => void (saveTimer.current && clearTimeout(saveTimer.current)), []);

  function pick(pref: ThemePref, saveNow = false) {
    chooseTheme(pref);
    if (saveNow) {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      void save(pref);
    } else saveSoon();
  }

  function hueAt(e: PointerEvent): number {
    const r = wheel.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    return norm((Math.atan2(dx, -dy) * 180) / Math.PI);
  }
  const drag = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    pick({ ...latest.current, hue: Math.round(hueAt(e) * 10) / 10 });
  };
  const keys = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 15 : 3;
    const delta: Record<string, number> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: 30,
      PageDown: -30,
    };
    if (e.key in delta) {
      e.preventDefault();
      pick({ ...theme, hue: norm(Math.round(theme.hue) + delta[e.key]!) });
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      pick({ ...theme, hue: e.key === 'Home' ? 0 : 359 });
    }
  };

  const isDefault = sameTheme(theme, DEFAULT_THEME);
  const thumbAngle = (theme.hue * Math.PI) / 180;
  const ringR = (WHEEL_SIZE / 2) * 0.78; // middle of the ring (the hole is 56% of the radius)
  const thumb = {
    left: WHEEL_SIZE / 2 + ringR * Math.sin(thumbAngle),
    top: WHEEL_SIZE / 2 - ringR * Math.cos(thumbAngle),
  };
  const shownChroma = Math.max(theme.chroma, 0.12);

  return (
    <>
      <div className="lbl">Theme colour</div>
      <div className="card stack theme-card" style={{ gap: 14 }} data-testid="theme-settings">
        <div className="theme-wheel-wrap">
          <div
            ref={wheel}
            className="theme-wheel"
            style={{
              width: WHEEL_SIZE,
              height: WHEEL_SIZE,
              background: wheelGradient(shownChroma),
            }}
            role="slider"
            tabIndex={0}
            aria-label="Theme colour hue"
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(theme.hue)}
            aria-valuetext={`${Math.round(theme.hue)} degrees around the colour wheel`}
            onKeyDown={keys}
            onKeyUp={() => saveSoon()}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pick({ ...theme, hue: Math.round(hueAt(e) * 10) / 10 });
            }}
            onPointerMove={drag}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                e.currentTarget.releasePointerCapture(e.pointerId);
              pick(latest.current, true);
            }}
            onPointerCancel={() => pick(latest.current, true)}
          >
            <div className="theme-hole">
              <span className="theme-dot" style={{ background: palette.accent }} />
              <small className="muted num">{palette.accent.toUpperCase()}</small>
            </div>
            <span className="theme-thumb" style={{ ...thumb, background: palette.accent }} />
          </div>
        </div>

        <label className="theme-vivid">
          <span>Vividness</span>
          <input
            type="range"
            min={0}
            max={30}
            step={1}
            value={Math.round(Math.min(theme.chroma, 0.3) * 100)}
            aria-label="Vividness"
            onChange={(e) => pick({ ...theme, chroma: Number(e.target.value) / 100 })}
            onPointerUp={() => pick(latest.current, true)}
            onKeyUp={() => saveSoon()}
          />
          <small className="muted">Muted to bold</small>
        </label>

        <div className="theme-presets" role="group" aria-label="Preset colours">
          {THEME_PRESETS.map((p) => {
            const on = sameTheme(theme, p.pref);
            return (
              <button
                key={p.key}
                type="button"
                className="theme-preset"
                aria-pressed={on}
                data-testid={`theme-preset-${p.key}`}
                onClick={() => pick(p.pref, true)}
              >
                <i style={{ background: buildPalette(p.pref).accent }} />
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="theme-preview" aria-label="Preview" data-testid="theme-preview">
          <Rings values={[0.8, 0.55, 0.3]} size={64} label="Preview rings" />
          <div className="theme-preview-col">
            <span className="btn sm" aria-hidden>
              Button
            </span>
            <span className="theme-pill" aria-hidden>
              Pill
            </span>
          </div>
          <div className="theme-story" aria-hidden>
            <b>12,480</b>
            <span>steps</span>
          </div>
        </div>

        <AppIconSetting />

        <button
          type="button"
          className="btn secondary sm"
          disabled={isDefault}
          onClick={() => {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            resetTheme();
            void save(null);
          }}
        >
          Reset to default
        </button>
      </div>
    </>
  );
}
