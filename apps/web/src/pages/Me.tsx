import type { MeUser } from '@gauntlet/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DisplaySettings } from '../components/DisplaySettings';
import { ThemeSettings } from '../components/ThemeSettings';
import { Icon } from '../components/Icon';
import { LevelChip } from '../components/LevelChip';
import { LevelPill } from '../components/TodayBadges';
import { Avatar, ErrorBox, Header, Screen, toast, Toggle } from '../components/ui';
import { del, patch } from '../lib/api';
import { useAuth } from '../lib/auth';
import { loadVibration, setVibration } from '../lib/haptics';
import { isAndroid, isNative } from '../lib/platform';
import { LegalLinks } from '../components/LegalLinks';
import { useReviewList } from '../lib/reviewQueries';
import { monthName } from '@gauntlet/shared';

export function MePage() {
  const { user, setUser, logout, mode } = useAuth();
  // Trying the app without an account.
  const noAccount = mode === 'local';
  const navigate = useNavigate();
  const [name, setName] = useState(user?.displayName ?? '');
  const [error, setError] = useState<unknown>(null);
  const [vibration, setVibrationOn] = useState(true);
  useEffect(() => {
    if (isNative) void loadVibration().then(setVibrationOn);
  }, []);
  if (!user) return null;

  async function saveName() {
    if (!name.trim() || name.trim() === user!.displayName) return;
    try {
      setUser(await patch<MeUser>('/api/me', { displayName: name.trim() }));
      toast('Saved');
    } catch (err) {
      setError(err);
    }
  }

  async function deleteAccount() {
    if (
      !confirm(
        noAccount
          ? 'Delete everything Gauntlet stored on this phone? Your Health Connect / Apple Health data is not touched.'
          : 'Delete your Gauntlet data? This removes your scores and settings, and deletes challenges you created for everyone in them. Your Health Connect / Apple Health data is not touched. This cannot be undone.',
      )
    )
      return;
    try {
      await del('/api/me');
      await logout();
      navigate('/login');
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Screen>
      <Header title="Profile" back="/" />
      <div className="row" style={{ marginBottom: 18 }}>
        <Avatar user={user} size={64} me />
        <div className="grow">
          <div style={{ fontWeight: 800, fontSize: 20 }}>{user.displayName}</div>
          <div className="muted" style={{ fontSize: 14 }}>
            {noAccount ? 'No account · on this phone only' : user.email}
          </div>
        </div>
        {!noAccount && <LevelPill />}
      </div>
      <ErrorBox error={error} />
      <div className="lbl">Display name</div>
      <label className="input">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          maxLength={40}
          aria-label="Display name"
        />
        <span>Shown to friends</span>
      </label>

      <div className="lbl">Settings</div>
      <div className="list">
        {!noAccount && (
          <Link to={`/u/${user.id}`} className="item">
            <Icon name="trophy" size={20} />
            <div className="grow t">Your profile, trophies & stats</div>
            <Icon name="chevron" size={18} />
          </Link>
        )}
        {!noAccount && (
          <Link to="/badges" className="item">
            <Icon name="target" size={20} />
            <div className="grow t">Badges & level</div>
            <LevelChip level={user.level} />
            <Icon name="chevron" size={18} />
          </Link>
        )}
        {!noAccount && (
          <Link to="/me/notifications" className="item">
            <Icon name="bell" size={20} />
            <div className="grow t">Notifications</div>
            <Icon name="chevron" size={18} />
          </Link>
        )}
        <Link to="/sources" className="item">
          <Icon name="settings" size={20} />
          <div className="grow t">Data sources & privacy</div>
          <Icon name="chevron" size={18} />
        </Link>
        {isAndroid && (
          <Link to="/me/wallpaper" className="item">
            <Icon name="moon" size={20} />
            <div className="grow t">Live wallpaper</div>
            <Icon name="chevron" size={18} />
          </Link>
        )}
        {isNative && (
          <div className="item">
            <Icon name="pulse" size={20} />
            <div className="grow">
              <div className="t">Vibration</div>
              <small>A little buzz when you react, refresh or take the lead</small>
            </div>
            <Toggle
              checked={vibration}
              onChange={(on) => {
                setVibrationOn(on);
                void setVibration(on);
              }}
              label="Vibration"
            />
          </div>
        )}
        <div className="item">
          <Icon name="today" size={20} />
          <div className="grow">
            <div className="t">Time zone</div>
            <small>{user.timezone}</small>
          </div>
        </div>
      </div>

      <DisplaySettings />
      <ThemeSettings />
      <PastReviews />

      <div className="stack" style={{ marginTop: 24 }}>
        <button
          className="btn secondary"
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
        >
          {noAccount ? 'Leave' : 'Sign out'}
        </button>
        <button className="btn danger" onClick={deleteAccount}>
          {noAccount ? 'Delete data on this phone' : 'Delete my Gauntlet data'}
        </button>
      </div>
      <LegalLinks />
      {!noAccount && (
        <p className="muted center" style={{ fontSize: 12, lineHeight: 1.5 }}>
          Your Cor925 account is shared with other Cor925 apps. To delete the account itself, use
          Delete account above.
        </p>
      )}
    </Screen>
  );
}

/** Every month and year with something to look back on (the last year of months, then all years). */
function PastReviews() {
  const list = useReviewList();
  const [all, setAll] = useState(false);
  if (!list.data || (!list.data.months.length && !list.data.years.length)) return null;
  const months = all ? list.data.months : list.data.months.slice(0, 12);
  const row = (id: string, title: string) => (
    <Link key={id} to={`/review/${id}`} className="item">
      <Icon name="trends" size={20} />
      <div className="grow t">{title}</div>
      <Icon name="chevron" size={18} />
    </Link>
  );
  return (
    <>
      <div className="lbl">Looking back</div>
      <div className="list">
        {list.data.years.map((y) => row(y, `${y} in review`))}
        {months.map((m) => row(m, `${monthName(Number(m.slice(5)))} ${m.slice(0, 4)}`))}
        {list.data.months.length > 12 && (
          <button className="item" onClick={() => setAll((a) => !a)}>
            <div className="grow t muted">
              {all ? 'Show fewer' : `Show all ${list.data.months.length} months`}
            </div>
          </button>
        )}
      </div>
    </>
  );
}
