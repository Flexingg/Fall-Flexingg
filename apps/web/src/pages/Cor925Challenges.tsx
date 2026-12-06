import { addDays, todayIn, type MetricKey, type ScoringMode, type Standing } from '@gauntlet/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Empty, ErrorBox, Header, Screen, Seg, toast } from '../components/ui';
import { useAuth } from '../lib/auth';
import {
  COR925_URLS,
  createPrivateChallenge,
  joinChallengeByCode,
  leaveOrDeleteChallenge,
  listMyChallenges,
  loadChallengeStandings,
  type Cor925Challenge,
  type ParticipantScoreDoc,
} from '../lib/cor925';
import { cor925State, syncLocalHealthConnect } from '../lib/cor925/storeSession';
import { timezone } from '../lib/platform';
import { shareLink } from '../lib/share';

const QUICK_METRICS: { key: MetricKey; label: string }[] = [
  { key: 'steps', label: 'Steps' },
  { key: 'distance', label: 'Distance (km)' },
  { key: 'active_calories', label: 'Active calories' },
  { key: 'sleep', label: 'Sleep (hours)' },
  { key: 'water_goal', label: 'Water goal %' },
  { key: 'calorie_adherence', label: 'Calorie goal adherence' },
  { key: 'weight_goal', label: 'Weight goal % (private)' },
];

/**
 * Friends-only / private invite-link Challenges screen for the Cor925 store build.
 * No global Discover tab. Only derived daily scores for joined challenges leave the device.
 */
export function Cor925ChallengesPage() {
  const { loginCor925Google } = useAuth();
  const profile = cor925State.profile;
  const db = cor925State.db;
  const backend = cor925State.backend;
  const isCloud = Boolean(profile?.cloud && db && backend);

  const [tab, setTab] = useState<'live' | 'done'>('live');
  const [challenges, setChallenges] = useState<Cor925Challenge[]>([]);
  const [standingsMap, setStandingsMap] = useState<
    Record<string, { standings: Standing[]; participants: ParticipantScoreDoc[] }>
  >({});
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<MetricKey>('steps');
  const [scoring, setScoring] = useState<ScoringMode>('total');
  const [durationDays, setDurationDays] = useState(7);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const today = todayIn(timezone);

  const refresh = useCallback(async () => {
    if (!db || !profile?.cloud) return;
    setError(null);
    try {
      const list = await listMyChallenges(db, profile.uid);
      setChallenges(list);
      const entries = await Promise.all(
        list.map(async (c) => [c.id, await loadChallengeStandings(db, c, today)] as const),
      );
      setStandingsMap(Object.fromEntries(entries));
    } catch (err) {
      setError(err);
    }
  }, [db, profile, today]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!isCloud) {
    return (
      <Screen>
        <Header title="Challenges" />
        <div className="card stack" style={{ gap: 12 }}>
          <div style={{ fontWeight: 700 }}>Private challenges with friends</div>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>
            Sign in with your Cor925 account to create private friend challenges or join with an
            invite code. Only the daily scores for challenges you join are ever uploaded.
          </p>
          <ErrorBox error={error} />
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await loginCor925Google();
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Signing in…' : 'Sign in with Google (Cor925)'}
          </button>
        </div>
      </Screen>
    );
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!db || !profile || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const end = addDays(today, Math.max(1, durationDays - 1));
      const created = await createPrivateChallenge(db, profile.uid, {
        name: name.trim(),
        metric,
        scoring,
        startDate: today,
        endDate: end,
        timezone,
        withInviteLink: true,
      });
      setName('');
      setCreating(false);
      toast(created.inviteCode ? `Created! Code: ${created.inviteCode}` : 'Challenge created');
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onJoin(e: FormEvent) {
    e.preventDefault();
    if (!db || !profile || joinCode.trim().length < 8) return;
    setBusy(true);
    setError(null);
    try {
      await joinChallengeByCode(db, joinCode, profile.uid);
      setJoinCode('');
      toast('Joined challenge!');
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onSyncAndPublish() {
    if (!backend) return;
    setBusy(true);
    setError(null);
    try {
      await syncLocalHealthConnect(14).catch(() => {});
      await backend.syncSalt(30).catch(() => {});
      const { published } = await backend.publishActiveChallenges();
      toast(`Synced and published scores for ${published} challenge${published === 1 ? '' : 's'}`);
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const visible = challenges.filter((c) => (tab === 'live' ? c.endDate >= today : c.endDate < today));

  return (
    <Screen>
      <Header
        title="Challenges"
        action={
          <button
            type="button"
            className="btn primary"
            style={{ padding: '6px 12px', fontSize: 13 }}
            onClick={() => setCreating((v) => !v)}
          >
            {creating ? 'Close' : '+ New'}
          </button>
        }
      />

      <Seg
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'live', label: 'Mine' },
          { value: 'done', label: 'Finished' },
        ]}
      />
      <div style={{ height: 14 }} />
      <ErrorBox error={error} />

      <div className="row" style={{ gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          className="btn ghost grow"
          disabled={busy}
          onClick={onSyncAndPublish}
        >
          {busy ? 'Syncing…' : 'Sync Health Connect & Publish Scores'}
        </button>
      </div>

      {creating && (
        <form onSubmit={onCreate} className="card stack" style={{ gap: 10, marginBottom: 16 }}>
          <div style={{ fontWeight: 700 }}>New private challenge</div>
          <label className="input">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. 7-Day Step Sprint"
              maxLength={120}
              required
            />
          </label>
          <label className="input">
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as MetricKey)}
              aria-label="Metric"
            >
              {QUICK_METRICS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <div className="row" style={{ gap: 8 }}>
            <label className="input grow">
              <select
                value={scoring}
                onChange={(e) => setScoring(e.target.value as ScoringMode)}
                aria-label="Scoring"
              >
                <option value="total">Biggest total</option>
                <option value="daily_avg">Best daily average</option>
                <option value="best_day">Best single day</option>
              </select>
            </label>
            <label className="input" style={{ width: 96 }}>
              <input
                type="number"
                min={1}
                max={90}
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value) || 7)}
                aria-label="Days"
              />
              <span>days</span>
            </label>
          </div>
          <button type="submit" className="btn primary" disabled={busy || !name.trim()}>
            Create &amp; generate invite link
          </button>
        </form>
      )}

      <form onSubmit={onJoin} className="row" style={{ gap: 8, marginBottom: 18 }}>
        <label className="input grow">
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Join with 8-char invite code"
            maxLength={8}
            autoCapitalize="characters"
            aria-label="Challenge invite code"
          />
        </label>
        <button type="submit" className="btn ghost" disabled={busy || joinCode.trim().length < 8}>
          Join
        </button>
      </form>

      {visible.length === 0 ? (
        <Empty title={tab === 'live' ? 'No active challenges' : 'No finished challenges'}>
          Create a private challenge above or join one with an 8-character invite code.
        </Empty>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((c) => {
            const detail = standingsMap[c.id];
            const nameByUid = new Map(
              (detail?.participants ?? []).map((p) => [p.uid, p.displayName || p.uid]),
            );
            return (
              <div key={c.id} className="card stack" style={{ gap: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{c.name}</div>
                    <small className="muted">
                      {c.metric} · {c.startDate} → {c.endDate} · {c.members.length} in
                    </small>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {c.inviteCode && (
                      <button
                        type="button"
                        className="btn ghost"
                        style={{ fontSize: 12, padding: '4px 10px' }}
                        onClick={async () => {
                          const res = await shareLink(
                            `Join ${c.name} on Gauntlet`,
                            `Use code ${c.inviteCode} to join my private Gauntlet challenge.`,
                            COR925_URLS.challengeInvite(c.inviteCode!),
                          );
                          if (res === 'copied') toast(`Code ${c.inviteCode} copied`);
                        }}
                      >
                        Share {c.inviteCode}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn ghost"
                      style={{ fontSize: 12, padding: '4px 10px' }}
                      onClick={async () => {
                        if (!db || !profile) return;
                        await leaveOrDeleteChallenge(db, c.id, profile.uid);
                        toast('Removed from challenge');
                        await refresh();
                      }}
                    >
                      {c.members.length <= 1 ? 'Delete' : 'Leave'}
                    </button>
                  </div>
                </div>
                {(detail?.standings ?? []).length > 0 && (
                  <div className="stack" style={{ gap: 4, marginTop: 4 }}>
                    {detail!.standings.map((s) => (
                      <div
                        key={s.userId}
                        className="row"
                        style={{ justifyContent: 'space-between', fontSize: 14 }}
                      >
                        <span>
                          #{s.rank} {nameByUid.get(s.userId) ?? s.userId}
                        </span>
                        <strong>{s.score != null ? Math.round(s.score).toLocaleString() : '—'}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Screen>
  );
}
