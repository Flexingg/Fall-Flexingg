import {
  formatRaceTime,
  healthShareNote,
  isMetricKey,
  metricDef,
  needsWeightGoal,
  scoringLabel,
  toDisplayUnit,
  type WeightGoalParams,
} from '@gauntlet/shared';
import { ArrangeTeams, SeriesCard, TeamLeaderboard, TeamPicker } from '../components/TeamsView';
import { ChallengeEvents } from '../components/ChallengeEvents';
import { SoloCard } from '../components/SoloCard';
import { EditChallenge } from '../components/EditChallenge';
import { WeightGoalFields } from '../components/WeightGoal';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Icon } from '../components/Icon';
import { GetTheApp } from '../components/GetTheApp';
import { ChallengeHealth } from '../components/ChallengeHealth';
import { Podium, StandingsList } from '../components/Standings';
import { ErrorBox, Header, NoSourcesNote, Screen, ShowEventsNotice, toast } from '../components/ui';
import { SkeletonCard, SkeletonChart, SkeletonGroup, SkeletonList } from '../components/Skeleton';
import { del, patch, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getDisplay } from '../lib/display';
import { dateRange, daysLeftText, fmt, fmtFlex, fmtQtyFlex, fmtSolo } from '../lib/format';
import { keys, useChallenge, useProgress, useToday } from '../lib/queries';
import { ProgressChart } from '../components/ProgressChart';
import { shareLink } from '../lib/share';
import { deferAction } from '../lib/undo';
import { QrSheet } from '../components/QrSheet';
import { SeriesRecord, StakeChip, StakeResult } from '../components/Stake';
import type { ChallengeDetail, Invite } from '@gauntlet/shared';
import { invalidateSyncedData } from '../lib/syncedData';

export function ChallengeDetailPage() {
  const { id = '' } = useParams();
  const q = useChallenge(id);
  const progress = useProgress(id);
  const today = useToday();
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [weightGoal, setWeightGoal] = useState<WeightGoalParams | null>(null);
  const [qr, setQr] = useState<Invite | null>(null);
  const [pickedTeam, setPickedTeam] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const c = q.data;
  const solo = !!c?.soloConfig;
  const shareNote = c && !c.solo && isMetricKey(c.metric) ? healthShareNote(c.metric) : null;
  const needsTarget = !!c && needsWeightGoal(c.metric) && !c.myParams?.weightGoal;
  const params = needsTarget && weightGoal ? { weightGoal } : undefined;
  // Team challenges: you pick a team to join; an invite may already suggest one.
  const teamChoice = pickedTeam ?? c?.myTeamId ?? null;
  const teamBody = c?.teams ? { teamId: teamChoice ?? undefined } : {};
  const needsTeam = !!c?.teams && !teamChoice;
  const canSwitchTeam = c?.teams && c.myState === 'joined' && c.status === 'upcoming';

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await invalidateSyncedData(qc);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function invite() {
    const inv = await post<Invite>('/api/invites', { kind: 'challenge', challengeId: id });
    const r = await shareLink(
      `Join ${c!.name} on Gauntlet`,
      `${user?.displayName} challenged you: ${c!.name}`,
      inv.url,
    );
    if (r === 'copied') toast('Invite link copied');
  }

  async function showQr() {
    setQr(await post<Invite>('/api/invites', { kind: 'challenge', challengeId: id }));
  }

  async function rematch() {
    await act(async () => {
      const next = await post<ChallengeDetail>(`/api/challenges/${id}/rematch`);
      navigate(`/c/${next.id}`);
    });
  }

  return (
    <Screen>
      <Header
        title={c?.name ?? ' '}
        back="/challenges"
        action={
          c && c.createdBy === user?.id && c.status !== 'completed' ? (
            <button
              className="btn sm secondary"
              style={{ width: 'auto' }}
              onClick={() => setEditing((e) => !e)}
              aria-expanded={editing}
            >
              Edit
            </button>
          ) : undefined
        }
      />
      <ErrorBox error={q.error ?? error} />
      {q.isPending && (
        <SkeletonGroup>
          <SkeletonCard lines={2} />
          <SkeletonChart height={150} bars={10} />
          <SkeletonList rows={4} />
        </SkeletonGroup>
      )}
      {c && (
        <>
          <p className="muted" style={{ marginTop: -8, marginBottom: 14, fontSize: 14 }}>
            {c.metricLabel} ·{' '}
            {solo
              ? 'Solo'
              : // Metrics with their own wording ("Average deep sleep") already say how it is won.
                isMetricKey(c.metric) && metricDef(c.metric).modes?.[c.scoring]
                ? 'Everyone ranked'
                : scoringLabel(c.scoring, c.aggregate)}
            {c.goal ? ` · ${fmt(c.goal, c)}${c.scoring === 'streak' ? '/day' : ''}` : ''} ·{' '}
            {dateRange(c.startDate, c.endDate)} · {daysLeftText(c)}
            {c.series ? ` · Round ${c.series.round}` : ''}
            {c.recurrence
              ? c.recurrence.every === 'week'
                ? ' · Repeats weekly'
                : ' · Repeats monthly'
              : ''}
            {c.visibility === 'public' ? ' · Public' : ''}
            {c.featured ? ' · Featured' : ''}
          </p>

          {shareNote && c.myState === 'joined' && (
            <p className="muted" style={{ fontSize: 12, marginTop: -6, marginBottom: 12 }}>
              {shareNote}
            </p>
          )}
          {c.stake && !c.stakeInfo && <StakeChip stake={c.stake} />}
          <SeriesRecord c={c} />

          {user?.isAdmin && c.myState == null && c.visibility === 'private' && (
            <div className="notice" style={{ marginBottom: 14 }}>
              Private challenge, viewing as a server admin. This is read-only.
            </div>
          )}

          {(c.myState == null || c.myState === 'declined') &&
            c.visibility === 'public' &&
            c.status !== 'completed' && (
              <div className="card stack" style={{ marginBottom: 14 }}>
                <b>Open to everyone</b>
                {shareNote && <div className="notice">{shareNote}</div>}
                {c.showEvents && <ShowEventsNotice />}
                {today.data && !today.data.hasSources && <NoSourcesNote />}
                {c.teams && (
                  <TeamPicker teams={c.teams} value={teamChoice} onChange={setPickedTeam} />
                )}
                {user?.visibility === 'public' ? (
                  <button
                    className="btn"
                    disabled={busy || needsTeam}
                    onClick={() => act(() => post(`/api/challenges/${id}/join`, teamBody))}
                  >
                    {needsTeam ? 'Pick a team to join' : 'Join challenge'}
                  </button>
                ) : (
                  <p className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
                    Your profile is private. <Link to="/me">Make it public</Link> to join, so others
                    can see your name on the leaderboard.
                  </p>
                )}
              </div>
            )}

          {editing && <EditChallenge c={c} onDone={() => setEditing(false)} />}

          {c.myState === 'invited' && (
            <div className="card stack" style={{ marginBottom: 14 }}>
              <b>You're invited</b>
              {shareNote && <div className="notice">{shareNote}</div>}
              {c.showEvents && <ShowEventsNotice />}
              {c.teams && (
                <TeamPicker teams={c.teams} value={teamChoice} onChange={setPickedTeam} />
              )}
              {needsTarget && <WeightGoalFields value={weightGoal} onChange={setWeightGoal} />}
              <div className="row">
                <button
                  className="btn"
                  disabled={busy || (needsTarget && !weightGoal) || needsTeam}
                  onClick={() =>
                    act(() =>
                      post(`/api/challenges/${id}/respond`, { accept: true, params, ...teamBody }),
                    )
                  }
                >
                  Accept
                </button>
                <button
                  className="btn secondary"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await post(`/api/challenges/${id}/respond`, { accept: false });
                      navigate('/challenges');
                    })
                  }
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {c.myState === 'joined' && c.status !== 'completed' && (
            <>
              <GetTheApp />
              <ChallengeHealth metric={c.metric} />
            </>
          )}

          {c.status === 'completed' && (
            <Link to={`/c/${id}/result`} className="hero" style={{ marginBottom: 14 }}>
              <div className="badge">
                <Icon name="trophy" />
              </div>
              <div className="grow">
                <small>Challenge over</small>
                <b>See the results</b>
              </div>
            </Link>
          )}

          {c.stakeInfo && <StakeResult c={c} />}

          {c.myParams?.weightGoal && (
            <p className="muted" style={{ fontSize: 13, marginTop: -6, marginBottom: 12 }}>
              Your target: {c.myParams.weightGoal.direction}{' '}
              {c.myParams.weightGoal.targetType === 'percent'
                ? `${fmtFlex(c.myParams.weightGoal.target, 1)}%`
                : fmtQtyFlex(c.myParams.weightGoal.target, 'kg', 1)}
              . Only your % is shown.
            </p>
          )}
          {solo ? (
            <SoloCard c={c} />
          ) : (
            <>
              <TeamLeaderboard c={c} showScores />
              {!c.teams && <Podium challenge={c} />}
              {c.teams && c.standings.length > 0 && (
                <div className="lbl">
                  <span>People</span>
                </div>
              )}
              {c.standings.length > 0 ? (
                <StandingsList challenge={c} showToday={c.status === 'active'} />
              ) : (
                <div className="notice">Nobody has joined yet.</div>
              )}
            </>
          )}

          {progress.data && progress.data.dates.length > 0 && (
            <>
              <div className="lbl">Progress</div>
              <div className="card">
                <ProgressChart
                  data={progress.data}
                  format={(v) => fmtSolo(v, progress.data!.valueKind, c)}
                  axis={
                    c.unit === 'time' && progress.data.valueKind === 'metric'
                      ? formatRaceTime
                      : undefined
                  }
                  scale={
                    progress.data.valueKind === 'metric'
                      ? toDisplayUnit(1, c.unit, 0, getDisplay().units).value
                      : 1
                  }
                />
              </div>
            </>
          )}

          {canSwitchTeam && c.teams && (
            <div className="card stack" style={{ marginTop: 14, gap: 10 }}>
              <b>Your team</b>
              <TeamPicker
                teams={c.teams}
                value={c.myTeamId ?? null}
                disabled={busy}
                onChange={(teamId) =>
                  act(() => post(`/api/challenges/${id}/respond`, { accept: true, teamId }))
                }
              />
              <small className="muted">You can switch until the challenge starts.</small>
            </div>
          )}
          {c.teams && c.createdBy === user?.id && c.status === 'upcoming' && <ArrangeTeams c={c} />}
          <SeriesCard c={c} />

          {c.showEvents && c.myState === 'joined' && <ChallengeEvents c={c} />}

          {c.invited.length > 0 && (
            <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>
              Waiting on {c.invited.map((u) => u.displayName.split(' ')[0]).join(', ')}
            </p>
          )}

          {c.status !== 'completed' && c.myState === 'joined' && (
            <div className="stack" style={{ marginTop: 20 }}>
              {!solo && (
                <button className="btn" onClick={() => invite().catch(setError)}>
                  <Icon name="share" size={18} /> Invite friends
                </button>
              )}
              {!solo && (
                <button className="btn secondary" onClick={() => showQr().catch(setError)}>
                  Show QR code
                </button>
              )}
              {c.createdBy === user?.id && (c.status === 'upcoming' || solo) ? (
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await del(`/api/challenges/${id}`);
                      navigate('/challenges');
                    })
                  }
                >
                  {solo ? 'Delete this solo challenge' : 'Delete challenge'}
                </button>
              ) : (
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => {
                    // No "Are you sure?": leave now, send it in 5 s unless undone.
                    deferAction({
                      key: `leave:${id}`,
                      message: `Left ${c.name}`,
                      commit: () => post(`/api/challenges/${id}/leave`),
                      settle: (err) => {
                        if (err) toast(err instanceof Error ? err.message : 'Something went wrong');
                        qc.removeQueries({ queryKey: keys.challenge(id) });
                        void invalidateSyncedData(qc);
                      },
                    });
                    navigate('/challenges');
                  }}
                >
                  Leave challenge
                </button>
              )}
            </div>
          )}
          {c.status === 'completed' && c.myState === 'joined' && (
            <button className="btn" style={{ marginTop: 14 }} disabled={busy} onClick={rematch}>
              {busy ? <span className="spinner" /> : solo ? 'Run it again' : 'Rematch'}
            </button>
          )}
          {qr && (
            <QrSheet
              title={c.name}
              url={qr.url}
              expiresAt={qr.expiresAt}
              onClose={() => setQr(null)}
            />
          )}
          {user?.isAdmin && c.visibility === 'public' && c.status !== 'completed' && (
            <button
              className="btn ghost"
              style={{ marginTop: 8 }}
              disabled={busy}
              onClick={() =>
                act(() => patch(`/api/challenges/${id}/featured`, { featured: !c.featured }))
              }
            >
              {c.featured ? 'Unfeature' : 'Feature in Discover'}
            </button>
          )}
        </>
      )}
    </Screen>
  );
}
