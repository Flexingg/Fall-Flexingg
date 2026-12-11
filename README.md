# Gauntlet

Fitness challenges with your friends, whatever watch or app they use. Pick a metric, set the rules,
invite your crew, and race.

Gauntlet reads **Health Connect** (Android) and **Apple Health** (iPhone). Garmin, Fitbit, Samsung,
Oura, Polar, Strava, Whoop and most other apps write there, so one connection covers them all.
**Your raw health data never leaves your phone.** For each challenge you join, the phone works out
your daily score for that challenge's metric and shares only that number with the people in it.

- **Metrics at launch:** steps, distance, active minutes, active calories, workouts, sleep and its
  stages, resting heart rate, HRV, VO2 max, floors, longest run / ride, race-distance best times,
  weight goal (% of your own target; your weight stays on the phone), water, calories eaten.
- **Ways to win:** biggest total, best daily average, best single day, race to a target, longest
  streak; plus teams, side bets, weekly or monthly rounds and rematches.
- **Solo challenges:** against yourself: a total, a daily average, a streak, or beating your past
  self by a percentage.
- **Trends, rings, badges, a home-screen widget, a Wear OS tile and a live wallpaper.**
- **Friends only:** you add friends with a code or invite link; challenges are private to the
  people in them.

The plan to the first store release, and what is done, is in [docs/launch-plan.md](docs/launch-plan.md).

<p>
  <img src="design/app/01-today.png" width="200" alt="Today">
  <img src="design/app/03-challenge.png" width="200" alt="Challenge standings">
  <img src="design/app/04-new-challenge.png" width="200" alt="New challenge">
  <img src="design/app/08-result.png" width="200" alt="Result">
</p>

## How it fits together

There is no Gauntlet server. One React codebase (Capacitor) is the Android app, the iPhone app and
the web app at gauntlet.cor925.com.

- **Health data** is read with `@capgo/capacitor-health` into an on-phone store
  (`apps/web/src/lib/localHealth`). Day totals, sleep nights, workouts and best efforts are worked
  out there.
- **Accounts, friends and challenges** live in the shared **Cor925** Firebase project (the same
  account works in Word and Salt). The Firestore layout and its security rules are in
  [docs/cor925.md](docs/cor925.md) and in the `Flexingg/cor925` repository.
- **The screens** still ask for `/api/...` paths, but `apps/web/src/lib/api.ts` answers them in the
  app (`lib/local/router.ts`): `lib/local/me.ts` from the on-phone store, `challenges.ts`,
  `friends.ts` and `notifications.ts` from Firestore. Scoring, standings, solo pacing, teams and stakes
  are the same shared code (`packages/shared`) on every phone, so everyone sees the same result.
- **Scores:** after each health sync the phone writes
  `challenges/{id}/scores/{uid} = { daily: { "2026-12-01": 9412, ... } }` for every challenge it is
  in (`lib/local/scores.ts`).
- **Cloud Functions** (`apps/functions`) do what no phone can be trusted or awake for: they drop
  unbelievable daily numbers, alert someone who lost the lead, write each challenge's final result
  to `challengeState/{id}`, start the next round of recurring challenges, and deliver notifications
  to `users/{uid}/apps/gauntlet/inbox` (plus a push to the person's phones).
- **Without an account** ("Try it without an account") Today, Trends and Data sources work on the
  phone; friends and challenges ask you to sign in.

## Repository

```
apps/web          React + Vite app; Capacitor Android project in apps/web/android (phone + wear)
apps/functions    Cloud Functions (codebase "gauntlet" in the Cor925 Firebase project)
packages/shared   metrics catalog, scoring, solo, teams, stakes, badges, trends (shared by everything)
docs/             launch plan, Cor925 data layout, Play Console runbook
```

## Develop

```bash
pnpm install
pnpm --filter @gauntlet/web dev     # http://localhost:5173
pnpm typecheck && pnpm test
pnpm --filter @gauntlet/web build && pnpm --filter @gauntlet/web e2e
```

In a browser there is no Health Connect, so Today stays empty; sign in with Google to try friends
and challenges against the Cor925 project, or set `VITE_COR925_EMULATORS=1` to use the Firebase
emulators from `Flexingg/cor925`.

## Android

```bash
pnpm --filter @gauntlet/web cap:sync
cd apps/web/android && ./gradlew assembleDebug        # or bundleRelease for Google Play
```

- Application id `com.cor925.gauntlet`. Invite links (`https://gauntlet.cor925.com/j/<code>`) open
  the app.
- Health Connect: read-only, and only the 12 types behind the metrics above (see `ACCESS_GROUPS` in
  `apps/web/src/lib/healthRecords.ts` and the manifest). Gauntlet reads when it is opened or resumed.
- **Background job** (`android/app/src/main/java/cc/randalls/gauntlet/background`, Kotlin, driven
  by `src/lib/background.ts`): with "Keep challenges fresh" on, it raises step, distance, calorie
  and floor totals in running challenges every ~30 minutes with the app closed; with phone
  notifications on, it shows new items from the Cloud Functions' inbox. It signs in with the
  account's Firebase refresh token, kept in the app's private storage, and calls Firestore over
  HTTPS under the same security rules.
- **History import** (Data sources → Import history) reads Health Connect's older data on the phone
  (needs the "past data" permission, otherwise it stops at 30 days).
- **Widget and Wear OS.** The app publishes a small snapshot of Today every time it refreshes. The
  Wear OS tile (`apps/web/android/wear`) shares the phone app's id so the Wearable Data Layer pairs
  them.
- **Releases:** `.github/workflows/release.yml` builds a signed App Bundle, APK and Wear APK for each
  GitHub release (secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`; make the key once with `scripts/make-keystore.sh`).
  The Play Console steps are in [docs/play-store.md](docs/play-store.md).
- Icons and splash screens come from `apps/web/public/icons/*.svg`:
  `pnpm --filter @gauntlet/web icons`.
