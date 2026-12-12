import { App as CapApp } from '@capacitor/app';
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { WidgetBridge } from './components/WidgetBridge';
import { DisplaySync } from './components/DisplaySync';
import { PredictiveBack } from './components/PredictiveBack';
import { PullToRefresh } from './components/PullToRefresh';
import { Shortcuts } from './components/Shortcuts';
import { AutoRefresh } from './lib/freshness';
import { LaunchSplash, shouldShowSplash } from './components/LaunchSplash';
import { ToastHost } from './components/ui';
import { useAuth } from './lib/auth';
import { useDisplay } from './lib/display';
import { syncHealthConnectIfDue } from './lib/health';
import { publishScores } from './lib/local/scores';
import { configureBackground } from './lib/background';
import { invalidateSyncedData } from './lib/syncedData';
import { isAndroid, isNative } from './lib/platform';
import { NeedsAccount } from './components/NeedsAccount';
import { useWallpaper } from './lib/queries';
import { publishWallpaper } from './lib/wallpaper';
import { BadgeCelebration } from './components/BadgeCelebration';
import { DayPage } from './pages/Day';
import { ChallengesPage } from './pages/Challenges';
import { FriendsPage } from './pages/Friends';
import { LoginPage } from './pages/Login';
import { TodayPage } from './pages/Today';
import { TrendsPage } from './pages/Trends';
import { LoadFailed, RoutePrefetch, lazyPage } from './components/lazyPage';

// Screens off the main tabs load on demand and are fetched quietly once the app is idle.
const BadgesPage = lazyPage(() =>
  import('./pages/Badges').then((m) => ({ default: m.BadgesPage })),
);
const BadgeTimelinePage = lazyPage(() =>
  import('./pages/BadgeTimeline').then((m) => ({ default: m.BadgeTimelinePage })),
);
const EditRingsPage = lazyPage(() =>
  import('./pages/EditRings').then((m) => ({ default: m.EditRingsPage })),
);
const ChallengeDetailPage = lazyPage(() =>
  import('./pages/ChallengeDetail').then((m) => ({ default: m.ChallengeDetailPage })),
);
const FeedItemPage = lazyPage(() =>
  import('./pages/FeedItem').then((m) => ({ default: m.FeedItemPage })),
);
const JoinPage = lazyPage(() => import('./pages/Join').then((m) => ({ default: m.JoinPage })));
const MePage = lazyPage(() => import('./pages/Me').then((m) => ({ default: m.MePage })));
const NotificationSettingsPage = lazyPage(() =>
  import('./pages/NotificationSettings').then((m) => ({ default: m.NotificationSettingsPage })),
);
const NotificationsPage = lazyPage(() =>
  import('./pages/Notifications').then((m) => ({ default: m.NotificationsPage })),
);
const RecapPage = lazyPage(() => import('./pages/Recap').then((m) => ({ default: m.RecapPage })));
const ReviewPage = lazyPage(() =>
  import('./pages/Review').then((m) => ({ default: m.ReviewPage })),
);
const ProfilePage = lazyPage(() =>
  import('./pages/Profile').then((m) => ({ default: m.ProfilePage })),
);
const NewChallengePage = lazyPage(() =>
  import('./pages/NewChallenge').then((m) => ({ default: m.NewChallengePage })),
);
const ResultPage = lazyPage(() =>
  import('./pages/Result').then((m) => ({ default: m.ResultPage })),
);
const SourcesPage = lazyPage(() =>
  import('./pages/Sources').then((m) => ({ default: m.SourcesPage })),
);
const WallpaperPage = lazyPage(() =>
  import('./pages/Wallpaper').then((m) => ({ default: m.WallpaperPage })),
);
const WorkoutPage = lazyPage(() =>
  import('./pages/Workout').then((m) => ({ default: m.WorkoutPage })),
);
const PhoneAppsIndexPage = lazyPage(() =>
  import('./pages/PhoneApps').then((m) => ({ default: m.PhoneAppsIndexPage })),
);
const PhoneAppsPage = lazyPage(() =>
  import('./pages/PhoneApps').then((m) => ({ default: m.PhoneAppsPage })),
);

function Private({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'signedOut')
    return <Navigate to="/login" replace state={{ next: location.pathname + location.search }} />;
  return children;
}

/** Signed in on the welcome screen: back to where they were headed (an invite link), or Today. */
function AfterSignIn() {
  const next = (useLocation().state as { next?: string } | null)?.next;
  return <Navigate to={next?.startsWith('/') && !next.startsWith('//') ? next : '/'} replace />;
}

function Splash({ note }: { note?: string }) {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <img
        src="/icons/favicon.svg"
        width={72}
        height={72}
        alt="Gauntlet"
        style={{ borderRadius: 18 }}
      />
      {note && (
        <p role="status" className="muted" style={{ margin: 0, fontSize: 14 }}>
          {note}
        </p>
      )}
    </div>
  );
}

/** Where a tapped notification may take the app (the Android job opens https://<server>/<path>). */
const NOTIFICATION_PATH =
  /^\/(c\/[\w-]+(\/result)?|friends|notifications|recap\/[\w-]+|review\/[\d-]+|u\/[\w-]+(\/badges(\/timeline)?)?|badges(\/timeline)?|trends|challenges)$/;

/** Android: open invite links in-app, and push Health Connect data when the app comes to the front. */
function NativeBridge() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { status, user } = useAuth();
  useEffect(() => {
    if (!isNative) return;
    const openNotification = (url: string) => {
      try {
        const path = new URL(url).pathname.replace(/\/+$/, '');
        if (NOTIFICATION_PATH.test(path)) navigate(path);
      } catch {
        // Not a link we understand.
      }
    };
    // The app was closed when a notification was tapped.
    CapApp.getLaunchUrl()
      .then((l) => l?.url && openNotification(l.url))
      .catch(() => undefined);
    // (Back is not handled here: PredictiveBack owns it, so Android can animate it.)
    const subs = [
      CapApp.addListener('appUrlOpen', ({ url }) => {
        openNotification(url);
        const m = /\/j\/([\w-]+)/.exec(url);
        if (m) navigate(`/j/${m[1]}`);
        // The home-screen widget's challenge line (gauntlet-widget://open/c/<id>).
        const w = /^gauntlet-widget:\/\/open\/c\/([\w-]+)/.exec(url);
        if (w) navigate(`/c/${w[1]}`);
      }),
    ];
    // Tapped the widget's challenge while the app was closed: the link it launched with.
    CapApp.getLaunchUrl()
      .then((r) => {
        const w = r?.url ? /^gauntlet-widget:\/\/open\/c\/([\w-]+)/.exec(r.url) : null;
        if (w) navigate(`/c/${w[1]}`);
      })
      .catch(() => undefined);
    return () => subs.forEach((s) => s.then((h) => h.remove()));
  }, [navigate]);
  useEffect(() => {
    if (!isNative || status !== 'signedIn' || !user?.settings.healthConnectSync) return;
    // Read the latest from Health Connect / Apple Health, then share today's challenge scores.
    const run = () =>
      syncHealthConnectIfDue()
        .then(async (sent) => {
          await publishScores().catch(() => undefined);
          // The background job keeps going from here once the app is closed.
          await configureBackground();
          if (sent) await invalidateSyncedData(qc);
        })
        .catch(() => undefined);
    run();
    const sub = CapApp.addListener('resume', run);
    return () => {
      sub.then((h) => h.remove());
    };
  }, [status, user?.settings.healthConnectSync, qc]);
  // Keep the live wallpaper's copy of today's numbers current while the app is open (Android).
  const wallpaper = useWallpaper(isAndroid && status === 'signedIn');
  useEffect(() => {
    if (wallpaper.data) publishWallpaper(wallpaper.data).catch(() => undefined);
  }, [wallpaper.data]);
  return null;
}

export function App() {
  const { status } = useAuth();
  useDisplay(); // a change of units or clock re-renders every screen
  const [splash, setSplash] = useState(shouldShowSplash);
  return (
    <BrowserRouter>
      {splash && <LaunchSplash ready={status !== 'loading'} onDone={() => setSplash(false)} />}
      <div className="app">
        <NativeBridge />
        <PredictiveBack />
        <Shortcuts />
        <DisplaySync />
        <WidgetBridge />
        <AutoRefresh />
        <RoutePrefetch enabled={status === 'signedIn'} />
        {status === 'signedIn' && <PullToRefresh />}
        <LoadFailed>
          <Suspense fallback={null}>
            <Routes>
              <Route
                path="/login"
                element={
                  status === 'signedIn' ? (
                    <AfterSignIn />
                  ) : status === 'loading' ? (
                    <Splash />
                  ) : (
                    <LoginPage />
                  )
                }
              />
              <Route
                path="/j/:code"
                element={
                  <Private>
                    <NeedsAccount what="Invite">
                      <JoinPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/"
                element={
                  <Private>
                    <TodayPage />
                  </Private>
                }
              />
              <Route
                path="/day"
                element={
                  <Private>
                    <DayPage />
                  </Private>
                }
              />
              <Route
                path="/day/rings"
                element={
                  <Private>
                    <EditRingsPage />
                  </Private>
                }
              />
              <Route
                path="/challenges"
                element={
                  <Private>
                    <NeedsAccount what="Challenges">
                      <ChallengesPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/c/new"
                element={
                  <Private>
                    <NeedsAccount what="New challenge">
                      <NewChallengePage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/c/:id"
                element={
                  <Private>
                    <NeedsAccount what="Challenge">
                      <ChallengeDetailPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/c/:id/result"
                element={
                  <Private>
                    <NeedsAccount what="Result">
                      <ResultPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/feed/:eventId"
                element={
                  <Private>
                    <NeedsAccount what="Activity">
                      <FeedItemPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/friends"
                element={
                  <Private>
                    <NeedsAccount what="Friends">
                      <FriendsPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/u/:id"
                element={
                  <Private>
                    <NeedsAccount what="Profiles">
                      <ProfilePage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/badges/timeline"
                element={
                  <Private>
                    <NeedsAccount what="Badges">
                      <BadgeTimelinePage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/u/:id/badges/timeline"
                element={
                  <Private>
                    <NeedsAccount what="Badges">
                      <BadgeTimelinePage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/badges"
                element={
                  <Private>
                    <NeedsAccount what="Badges">
                      <BadgesPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/u/:id/badges"
                element={
                  <Private>
                    <NeedsAccount what="Badges">
                      <BadgesPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/workouts/:id"
                element={
                  <Private>
                    <NeedsAccount what="Workout details">
                      <WorkoutPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/trends"
                element={
                  <Private>
                    <TrendsPage />
                  </Private>
                }
              />
              <Route
                path="/sources"
                element={
                  <Private>
                    <SourcesPage />
                  </Private>
                }
              />
              <Route
                path="/sources/phone-apps"
                element={
                  <Private>
                    <PhoneAppsIndexPage />
                  </Private>
                }
              />
              <Route
                path="/sources/phone-apps/:metric"
                element={
                  <Private>
                    <PhoneAppsPage />
                  </Private>
                }
              />
              <Route
                path="/me"
                element={
                  <Private>
                    <MePage />
                  </Private>
                }
              />
              <Route
                path="/notifications"
                element={
                  <Private>
                    <NeedsAccount what="Notifications">
                      <NotificationsPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/me/notifications"
                element={
                  <Private>
                    <NeedsAccount what="Notifications">
                      <NotificationSettingsPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/recap/:week"
                element={
                  <Private>
                    <NeedsAccount what="Weekly recap">
                      <RecapPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/review/:period"
                element={
                  <Private>
                    <NeedsAccount what="Year in review">
                      <ReviewPage />
                    </NeedsAccount>
                  </Private>
                }
              />
              <Route
                path="/me/wallpaper"
                element={
                  <Private>
                    <WallpaperPage />
                  </Private>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </LoadFailed>
        <BadgeCelebration hold={splash} />
        <ToastHost />
      </div>
    </BrowserRouter>
  );
}
