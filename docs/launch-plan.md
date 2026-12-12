# Gauntlet launch plan (Play Store + App Store)

Goal: a fully working app in both stores at first launch, with nothing for a new user to set up.
Someone installs it (or taps a friend's invite link), signs in with Google or Apple, allows one
health permission, and is competing.

## Decisions

- **One backend: Cor925 Firebase** (project `cor-1-9-25`, shared with Word and Salt). There is no
  Gauntlet server and no SparkyFitness. The `apps/api` server, `packages/sparky`, the Fly.io/Docker
  deploy, the self-hosted Android flavor, "direct" mode, Garmin and the linked-app connectors are
  removed.
- **Health data comes only from Health Connect (Android) and HealthKit (iOS)**, read on the phone by
  `@capgo/capacitor-health`. Raw records stay on the phone; a challenge only receives the daily
  numbers for its own metric and dates. Garmin, Fitbit, Samsung, Oura, Strava and others are covered
  when they write to Health Connect / HealthKit.
- **Liftosaur, Hevy and Salt are out for launch.** That takes out the strength, macro/calorie-goal,
  water-goal, fasting and custom-measurement metrics. They can return later as on-phone connectors.
- **Stack stays React + Capacitor.** One codebase gives Android, iOS and the web app. Native code only
  where Capacitor can't do the job (background health sync, widgets, the watch tile).
- **Friends-only at launch.** Private challenges, invite links and friends. No public Discover,
  public profiles or admin screens.
- **Web app is hosted on cor925** at `gauntlet.cor925.com` (Firebase Hosting). It can view, join and
  create challenges and manage friends. It cannot read health data.

## Metrics at launch

Steps, distance, active minutes, active calories, workouts, sleep (and its stages), resting heart
rate, HRV, VO2 max, floors, longest run / ride, race-distance best times, weight goal (% of personal
target; raw weight never leaves the phone), water, calories eaten.

## Phases

### Phase 1: One backend, health data on the phone

1. Remove SparkyFitness and the self-hosted stack: `apps/api`, `packages/sparky`, `deploy/`,
   `Dockerfile`, the Fly workflows, the `sparky` Android flavor, direct mode, Garmin/linked apps,
   Hevy/Liftosaur/Salt, admin, the APK self-updater and Web Push keys.
2. Health Connect / HealthKit records go into the on-phone `LocalHealthStore` instead of being sent
   to a server. The day totals, sleep nights, workouts and best efforts the server used to work out
   are worked out on the phone.
3. A local data layer answers every request the screens make (`/api/...` paths), from the on-phone
   store and Firestore, using the same scoring code (`packages/shared`). The screens don't change
   shape; the server underneath them is replaced.
4. Firestore schema and rules (in `Flexingg/cor925`) for what the server used to keep: settings,
   rings, notifications, challenge feed, comments, reactions, teams, stakes, solo challenges.
   Rules tests for each.
5. Green build: typecheck, unit tests, web build, Android `play` build.

### Phase 2: Cloud Functions (`apps/functions`, codebase `gauntlet` in the Cor925 project)

Jobs that need to run when nobody has the app open. Needs the Blaze plan (expected to cost little).

- Finish challenges after their end date (with a time-zone grace period) and write the results.
- On score writes: lead changes, passed / caught-up alerts, milestones.
- Push notifications through Firebase Cloud Messaging (Android and iOS).
- Weekly recap; recurring challenges; expiring invites.
- Sanity-check scores (bounds per metric), the anti-cheat for client-reported numbers.
- Account deletion cleans up everything new.

### Phase 3: Background health sync

- Android: a WorkManager job reads Health Connect in the background (background-read permission on
  Android 14+) and publishes scores.
- iOS: HealthKit background delivery does the same.
- Without this, standings are only as fresh as each person's last app open.

### Phase 4: iOS

- Capacitor iOS project, HealthKit entitlement and usage strings, Sign in with Apple, FCM/APNs push,
  universal links, a WidgetKit widget (optional for launch).
- Needs a Mac with Xcode and an Apple Developer account.

### Phase 5: Web app on cor925

- A second Firebase Hosting target, `gauntlet.cor925.com`, serving the web build.
- `/.well-known/assetlinks.json` and `apple-app-site-association` so invite links open the app.
- Gauntlet section in `cor925.com/privacy`.

### Phase 6: New-user experience

- **Invite link is the onboarding**: `gauntlet.cor925.com/j/CODE` shows the challenge, lets the
  person sign in and join on the web, then points to the store. After installing and signing in
  with the same account, the challenge is already there (no deferred deep links needed).
- Ask for health permission when joining a challenge, and only for its metric.
- About five templates so creating a challenge is three taps; the full builder behind "Advanced".
- Keep the demo and the use-without-an-account mode.

### Phase 7: Testing

- End-to-end tests against the Firebase emulators.
- Physical devices: Pixel, Samsung (Samsung Health → Health Connect), iPhone, a phone paired with a
  Garmin.
- Offline, time zones, account deletion, accessibility.
- Done when a brand-new user goes from invite link to appearing in the standings in under two
  minutes, unaided, on both platforms.

### Phase 8: Store submission

- Play: closed test with 12 testers for 14 days (start as soon as Phase 1 is usable; it is the slowest
  step), Health Connect declaration, data safety form (`docs/play-store.md`).
- App Store: privacy labels, HealthKit review, TestFlight.

## Order

Phase 1 → Phase 2 (overlap), then 3 and 5, then 4, then 6–8. Start the Play closed test as soon as
Phase 1 is usable.

## Progress

See the bottom of this file; each phase step is ticked as it lands.

- [x] Phase 1.1 Remove the self-hosted stack
- [x] Phase 1.2 Health data into the on-phone store
- [x] Phase 1.3 Local data layer for every screen (see "Not yet on the phone" below)
- [x] Phase 1.4 Firestore rules and rules tests (Flexingg/cor925#8; deploy with `npm run deploy:rules`)
- [x] Phase 1.5 Green build: typecheck, unit tests, web build and the new end-to-end tests pass. The
      Android build runs in CI (`.github/workflows/ci.yml`).

- [x] Phase 5 code: Firebase Hosting config (`firebase.json`, target `gauntlet` → site
      `gauntlet-cor925`), the Web deploy workflow, app-link files from `scripts/well-known.sh`, and the
      cor925.com privacy page updated (Flexingg/cor925#8).
- [ ] Phase 5 setup (yours, in the Firebase console): add the Hosting site `gauntlet-cor925`, connect
      `gauntlet.cor925.com`, add it to Authentication → Authorized domains, then set the
      `ANDROID_CERT_SHA256` variable on this repository. (Deploys sign in keylessly as
      `github-deploy@cor-1-9-25.iam.gserviceaccount.com`; see the top of `.github/workflows/web.yml`.)

- [x] Phase 2.1 Cloud Functions (`apps/functions`): sanity-check published scores, lead-change
      alerts (at most one per person per challenge every 6 hours), final results in
      `challengeState/{id}` once late numbers stop counting, the next round of recurring
      challenges, and notifications for invites, new rounds, nudges and friend requests. They land in
      `users/{uid}/apps/gauntlet/inbox` (the bell reads it) and go out as pushes to registered
      devices. Rules and tests for `challengeState`, `inbox` and `devices` are in Flexingg/cor925#8.
      The challenge page's series card (rounds and season table) reads them.
- [ ] Phase 2 setup (yours): switch the Cor925 project to the Blaze plan; give the
      `github-deploy` service account the Cloud Functions Admin, Service Account User and Cloud
      Scheduler Admin roles (or set the repository variable `DEPLOY_FUNCTIONS=false` until then).
      The Web workflow then deploys the functions with Hosting. By hand:
      `pnpm --filter @gauntlet/functions build && npx firebase-tools deploy --only functions:gauntlet`.
- [ ] Phase 2.2 Instant push: register the device's Cloud Messaging token in
      `users/{uid}/apps/gauntlet/devices/{token}` (the functions already send to it). Needs
      `google-services.json` (Android) and an APNs key (iOS). Until then Android shows inbox
      notifications from the background job (Phase 3.1), up to ~30 minutes late.
- [ ] Phase 2.3 Weekly recap and the activity feed from functions.

- [x] Phase 6.1 New-user path: an invite link sends a signed-out visitor to a welcome that says
      they've been challenged (sign in, then straight back to the invite). On the web, a joined
      challenge shows "Get it on Google Play"; signing in on the phone brings it along.
- [x] Phase 6.2 Health permission when it matters: a challenge you're in asks for just the data its
      metric needs ("Allow Steps so your score counts"), then syncs.
- [x] Phase 6.3 Five templates (Step Week, Weekend Warrior, 10K-a-Day Streak, Sleep Champion,
      100 km Race): pick one, pick friends, start. The full builder is behind "Build your own" /
      "Customize". (Public challenges and Discover are gone, so the "Public" switch went too.)
- [x] Phase 3.1 Android background job (`android/.../background`, `src/lib/background.ts`): about
      every 30 minutes with the app closed it raises today's and yesterday's steps, distance, active
      calories and floors in running challenges straight from Health Connect (only upwards; opening
      the app publishes the exact figures with the chosen source apps), and shows new inbox
      notifications. Both are switches: "Keep challenges fresh" (Data sources, asks Health Connect
      for background reads) and "Phone notifications" (Notifications). No Google services or
      `google-services.json` needed. It replaces the old server-polling job.
- [ ] Phase 3.2 iPhone: HealthKit background delivery (with Phase 4).
- [x] Phase 4.1 iOS project (`apps/web/ios`, Swift Package Manager): Apple Health, native Sign in with
      Apple and Google sign-in (`packages/ios-native`), invite links, Android-only screens hidden.
      CI builds it for the simulator; `.github/workflows/ios.yml` uploads signed builds to
      TestFlight from GitHub's macOS runners (no Mac needed). Setup and what's left: `docs/ios.md`.
- [x] Phase 7.1 Signed-in end-to-end test against the Firebase emulators with Cor925's real rules
      (`apps/web/e2e/cloud`, `pnpm --filter @gauntlet/web e2e:cloud`): sign in, start a challenge
      from a template, a second person opens the invite link, signs in and joins. It found and fixed
      two bugs: signing in from an invite link went to Today instead of back to the invite, and
      joining by link failed because only members can read a challenge. CI runs it when the
      `COR925_REPO_TOKEN` secret (read access to Flexingg/cor925) is set.
- [ ] Phase 7.2 Physical devices, offline, time zones, accessibility (needs phones).
- [ ] Phase 6.4 First-run tour of Today and the iPhone App Store link (once the iOS app exists).

### Not yet on the phone

These screens worked on the server and come back in later phases. Until then they are hidden or
show a "later version" message:

- Badges and levels (the badge engine moves to the phone; earned badges sync through Firestore).
- Weekly recap, month and year in review, the activity heatmap and "compare with a friend".
- The activity feed with comments and reactions (Phase 2 writes feed items from Cloud Functions).
- Instant phone notifications (Phase 2.2). Android shows them from the background job within ~30
  minutes; the bell inside the app shows what the Cloud Functions delivered, plus what the phone
  can work out itself (friend requests, invites, finished challenges).
- Friends' workout details under Show Events: workouts never leave a phone, so only your own show.
- An owner moving other people between teams or shuffling teams (each person picks their own).
