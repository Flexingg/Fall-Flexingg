# Gauntlet on iPhone and iPad

The iOS app is the same React app in a Capacitor shell (`apps/web/ios`), built on GitHub's macOS
runners. No Mac is needed: CI builds it for the simulator on every change, and the **iOS** workflow
(`.github/workflows/ios.yml`) signs it and uploads it to TestFlight. Test it on an iPad with the
TestFlight app (Apple Health on iPad needs iPadOS 17 or later).

## What's in the app

- **Apple Health** through `@capgo/capacitor-health` (HealthKit read-only; the permission text is
  `NSHealthShareUsageDescription` in `ios/App/App/Info.plist`).
- **Sign in with Apple** and **Google sign-in**, both native, from `packages/ios-native` (Swift).
  They hand Firebase the token, the same way the Android app does.
- **Invite links**: `applinks:gauntlet.cor925.com` in `ios/App/App/App.entitlements`. They open the
  app once `APPLE_TEAM_ID` is set, because the Web workflow then publishes
  `/.well-known/apple-app-site-association`.
- Android-only parts (live wallpaper, widget, background job, "Choose which apps count", predictive
  back) are hidden on iPhone.

Firebase (`cor-1-9-25`) already has the iOS app `1:83345790157:ios:bb791cfbeae2c594208584`
(`com.cor925.gauntlet`), its Google OAuth client, and the Apple sign-in provider turned on for that
bundle ID.

## One-time setup (yours)

1. **Apple Developer Program** ($99/year): enroll in the Apple Developer app on the iPad, or at
   developer.apple.com. Note the **Team ID** (Membership details).
2. **App Store Connect → Apps → +**: a new iOS app, bundle ID `com.cor925.gauntlet`, name
   `Gauntlet: Fitness Challenges`. If the bundle ID isn't in the list yet, first add it at
   developer.apple.com → Certificates, IDs & Profiles → Identifiers, with **HealthKit**,
   **Sign in with Apple** and **Associated Domains** ticked.
3. **App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys**:
   generate a key with the **App Manager** role (Admin also works). Download the `.p8` once.
4. On the Gauntlet repository (from any computer with `gh`, or GitHub's website):
   ```bash
   gh variable set APPLE_TEAM_ID --body <TEAM_ID>
   gh secret set APP_STORE_CONNECT_KEY_ID --body <KEY_ID>
   gh secret set APP_STORE_CONNECT_ISSUER_ID --body <ISSUER_ID>
   gh secret set APP_STORE_CONNECT_KEY < AuthKey_<KEY_ID>.p8
   ```
5. **Actions → iOS → Run workflow**. When Apple has processed the build, it's in App Store
   Connect → TestFlight; add yourself as an internal tester and install it from the TestFlight
   app on the iPad.

## Before submitting to the App Store

- Screenshots for 6.9" iPhone and 13" iPad (take the iPad ones on the iPad; iPhone ones from the
  simulator or a friend's phone).
- App Privacy labels: the same answers as Google Play's data safety form (`docs/play-store.md`).
- Review notes: sign-in is optional; explain that health data stays on the device and only daily
  challenge scores are shared.
- HealthKit review: Apple checks the app uses Health data for what the permission text says.

## Not done yet

- Push notifications (APNs key + Firebase Cloud Messaging), Phase 2.2.
- HealthKit background delivery, Phase 3.2: until then, scores update when the app is opened.
- Home-screen widget (optional for launch).
