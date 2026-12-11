# Gauntlet on Google Play: Console Runbook

Everything to paste into Play Console for **Gauntlet** (`com.cor925.gauntlet`), mirroring Word's runbook (`Flexingg/Word/docs/play-store.md`).

## 0. Build

One Android app, `com.cor925.gauntlet`: Cor925 account (`cor-1-9-25`), Health Connect (12 read-only
types), friends-only private challenges. No self-updater and no `REQUEST_INSTALL_PACKAGES`.

```bash
pnpm --filter @gauntlet/web cap:sync
cd apps/web/android
./gradlew :app:bundleRelease :wear:bundleRelease
```

The Release workflow (`.github/workflows/release.yml`) builds and signs the same bundle for every
GitHub release.

### Firebase Setup (`cor-1-9-25`)

1. Firebase Console → **cor-1-9-25** → Project settings → Your apps → Android app `com.cor925.gauntlet` (registered: `1:83345790157:android:484c1452102eebf0208584`).
2. Add SHA-1 and SHA-256 fingerprints for:
   - Debug keystore (for local testing)
   - Upload keystore (`GAUNTLET_KEYSTORE_PATH`)
   - **Play App Signing** certificate (Play Console → Setup → App signing) after the first upload — required for Google Sign-In on Play installs.
3. Deploy updated rules and site from `Flexingg/cor925`:
   ```bash
   npm run deploy:rules
   npm run deploy:site
   ```

## 1. Store Listing

- **App name:** `Gauntlet: Fitness Challenges`
- **Category:** **Health & Fitness**
- **Free or paid:** Free · **Ads:** No
- **Website:** `https://cor925.com`
- **Privacy policy:** `https://cor925.com/privacy`
- **Support email:** `support@cor925.com`

## 2. App Content & Declarations

- **App access:** _"Sign-in is optional. Today, Trends and Health Connect sync work on the device without an account ("Try it without an account"). To test friends and challenges, sign in with any Google account."_
- **Target audience:** **13–15, 16–17, 18+** (do NOT tick under-13).
- **Health Apps Declaration:** **Yes** — select **Activity and fitness**, **Nutrition and weight management**, and **Sleep management**.
- **Health Connect Data Access Declaration (Read-only, 12 permissions):**
  - `READ_STEPS`, `READ_DISTANCE`, `READ_ACTIVE_CALORIES_BURNED`, `READ_EXERCISE`, `READ_FLOORS_CLIMBED` — Display daily activity rings, personal trends, solo goals, and compute derived daily scores for private friend challenges the user chooses to join.
  - `READ_SLEEP` — Display personal sleep trends and sleep-stage summaries on-device, and score opt-in sleep challenges.
  - `READ_RESTING_HEART_RATE`, `READ_HEART_RATE_VARIABILITY`, `READ_VO2_MAX` — Display personal heart/recovery trends on-device and score opt-in fitness challenges.
  - `READ_WEIGHT` — Display personal weight trends on-device and compute `% of personal goal reached` locally for weight-goal challenges (raw weight never leaves the device).
  - `READ_HYDRATION`, `READ_NUTRITION` — Display personal water and food-calorie trends on-device and score opt-in water or calories-eaten challenges.
  - `READ_HEALTH_DATA_HISTORY` — Optional user-initiated history backfill for personal trends and badges.
  - `READ_HEALTH_DATA_IN_BACKGROUND` — Optional ("Keep challenges fresh" in Data sources): about every 30 minutes, reads only today's and yesterday's step, distance, active-calorie and floor totals for challenges the user has joined, and updates their daily score in those challenges, so friends' standings stay current while the app is closed.

## 3. Data Safety Form

| Question                       | Answer                                                   |
| ------------------------------ | -------------------------------------------------------- |
| Collects or shares user data?  | **Yes**                                                  |
| All data encrypted in transit? | **Yes**                                                  |
| Way to request deletion?       | **Yes** (`https://cor925.com/delete-account` and in-app) |
| Account creation method        | **OAuth (Sign in with Google)**                          |

| Category                                            | Type                             | Collected / Shared                                                         | Notes                                                                                          |
| --------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Personal info                                       | **Name**, **Email address**      | Collected, optional, not shared                                            | From Google Sign-In (Cor925 account)                                                           |
| Health and fitness                                  | **Fitness info**                 | Collected, optional, shared **only** with challenge members the user joins | Derived daily challenge scores only; raw Health Connect records and raw weights stay on-device |
| App activity                                        | **Other user-generated content** | Collected, optional                                                        | Challenge names, side bets, nudges                                                             |
| Location, contacts, financial, messages, device IDs | —                                | Not collected                                                              |                                                                                                |

## 4. Closed Testing → Production

1. Upload `:app:bundleRelease` (and `:wear:bundleRelease` under the Wear OS release type) to **Internal testing** and verify Google Sign-In + Health Connect permissions on a physical Android device.
2. Promote to **Closed testing** with **12+ testers opted in for 14 consecutive days**.
3. Apply for Production once all App Content & Health Connect declarations show ✔.
