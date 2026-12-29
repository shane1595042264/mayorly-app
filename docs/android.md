# Mayorly on Android

Android 7 or later, app id `app.mayorly`. The APK installs directly. The AAB goes to Google Play. Keep using the same signing key and increase the version for every release. Changing keys usually means uninstalling and losing local data.

## Build and release

1. Deploy the API with the new phone routes. Use the existing Google web client and its registered `/oauth/google/callback`. Android opens the browser and proves it started the sign-in when trading the one-minute code. The code lives in one server process. If the app or server restarts during sign-in, start again.
2. In GitHub, Settings, Secrets and variables, Actions, Variables, set `MAIN_VITE_API_URL` to the HTTPS API origin without a final slash. Without it there is no account section.
3. With Java 21 installed, open Terminal in a private folder outside the repository. Run the command below. Choose a long unique password, supply your details and confirm. Keep two safe copies of the file. Keep the password separately.

   ```sh
   keytool -genkeypair -keystore mayorly.jks -storetype JKS -alias mayorly -keyalg RSA -keysize 4096 -validity 12000
   ```

4. On a Mac run `base64 -i mayorly.jks | tr -d '\n' | pbcopy`. In the same GitHub settings, Secrets, New repository secret, paste it as `ANDROID_KEYSTORE_BASE64`. Clear the clipboard. Add `ANDROID_KEYSTORE_PASSWORD` (store password), `ANDROID_KEY_ALIAS` (`mayorly`) and `ANDROID_KEY_PASSWORD` (key password, the store password if you pressed Return). Only give trusted people branch write access.
5. In Actions, Android, Run workflow, choose the branch. Leave version and source empty to use that branch and the number from `scripts/version.mjs`. A branch push or pull request that touches phone files runs checks too. The job runs unit tests and lint, builds both packages, then opens the APK on an API 36 emulator.
6. Download `release-android`. Attach its APK, AAB and `mayorly-android.json` to the matching GitHub release. Pull requests and builds without a keystore use a temporary debug key and produce only `android-test-build`. Never publish it. For automatic releases the caller must use `./.github/workflows/android.yml` with `version`, `source` and `secrets: inherit`, and publish only `release-android`. The current main release workflow does not do this.

For a local build with Node 22, JDK 21 and Android SDK 36, set `MAYORLY_VERSION` to three numbers and `MAIN_VITE_API_URL` as above. Set `ANDROID_KEYSTORE` to the absolute file path and the three other signing variables for a real release. The code is major × 1,000,000 + minor × 1,000 + patch. Keep minor and patch below 1,000.

```sh
npm ci --ignore-scripts
npm run phone:build
npx cap sync android
cd mobile/android
./gradlew :app:testReleaseUnitTest :app:lintRelease :app:assembleRelease :app:bundleRelease
```

Outputs are under `app/build/outputs`. The page, Capacitor settings and raw chimes are generated. Run `node scripts/make-icon.mjs --android` after a change to the tomato.

## On the phone

The same page runs the timer and syncs while open. Android keeps sign-in and AI keys encrypted with the Keystore. Allow notifications when asked and allow exact alarms if prompted on Android 12. The system rings scheduled ends and reminders while closed and restores pending alarms after reboot and unlock. Battery restrictions, silent mode and closely spaced alarms in idle can delay or silence alerts. Force stop cancels alarms. Notification buttons open Mayorly to act.

Android counts down the current block in an ongoing notification and may promote it on Android 16. Desk and Today widgets use the last plan. Share text into Capture, open Mayorly links or dictate with the system speech service, which may use the network. There is no background sync for changes on other devices, Siri, Apple sign-in, Contacts, system calendar or Reminders import, place alerts, Screen Time, system search or iPhone lock-screen controls.

Newer pages from GitHub are checked against the zip digest and the Android id inside `phone.json`. A native change offers the release APK in Settings. Check Google sign-in, links, widgets, Back, dictation, locked and rebooted alarms, buttons, sync and a page update on a phone before distributing.

## Google Play

1. Create the app in Play Console. Choose Play App Signing before the first upload. To update direct APK installs with Play, supply the same app signing key using Play's export instructions. A separate Play-generated signing key makes the two installs incompatible.
2. Upload the signed AAB to internal testing. Complete the store listing, privacy policy, data safety, content rating, app access and permissions declarations. Explain why the timer needs exact alarms. Review the external APK link and over-the-air updates against Play requirements before publication.
3. Install from the test track, verify an upgrade and complete any required closed testing. Submit for review and roll out gradually.
