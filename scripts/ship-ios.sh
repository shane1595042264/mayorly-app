#!/bin/sh
# Ship to the iPhone: build the web layer, put it in the iOS app, build and sign the app with the
# Apple ID in Xcode, install it on the phone over USB or Wi-Fi, and open it. After this, pushes to
# main reach the phone on their own (src/phone/updater.ts); only a change to the native shell
# (a Capacitor package, the iOS project) needs this again.
#
#   npm run ship:ios                         the first paired iPhone that can be reached
#   IOS_DEVICE="jphone" npm run ship:ios     a phone by name or id
#   IOS_TEAM=ABCDE12345 npm run ship:ios     a team, when the keychain holds more than one
#   IOS_SIM=1 npm run ship:ios               the booted simulator instead, no signing
#   IOS_FORCE=0 npm run ship:ios             without the eye break's force mode, as TestFlight has it
#
# The phone gets the eye break's force mode as well (MAYOR-99), out of a project made here from App.xcodeproj
# (scripts/ios-force.mjs): its entitlement is for one's own devices, so ship:testflight carries none of it. It
# needs the paid Developer Program.
#
# Once per Mac: Xcode, Settings, Accounts, add your Apple ID (a free one works). Once per phone:
# Settings, Privacy & Security, Developer Mode on, and pair it with this Mac (cable once, then
# Wi-Fi). With a free Apple ID an install lasts seven days. The paid Developer Program (joined
# 2026-12-02) keeps the same team id and signs for a year, until the Apple Development
# certificate runs out; a week-long profile cached from the free days is used until it is
# moved out of ~/Library/Developer/Xcode/UserData/Provisioning Profiles.
set -eu
cd "$(dirname "$0")/.."

# Nothing goes onto the phone that is not proven (scripts/check.mjs), as on the Mac.
WHAT=$(git rev-parse HEAD)
node scripts/check.mjs --install || { echo "ship-ios: not proven, so nothing was built and nothing installed" >&2; exit 1; }

npm run phone:build
# The watch's native client uses the same API as the phone's production page.
MAYORLY_API=$(node --input-type=module -e 'import { loadEnv } from "vite"; process.stdout.write(loadEnv("production", process.cwd(), "MAIN_VITE_API_URL").MAIN_VITE_API_URL ?? "")')
npx cap sync ios >/dev/null
PROJECT=mobile/ios/App/App.xcodeproj
DERIVED=mobile/ios/DerivedData
# Swift packages download Capacitor's prebuilt framework from GitHub; looking for GitHub
# credentials in the keychain first can stop on a prompt nobody sees, so netrc only.
# Every install is a new binary to Capacitor, so it starts from the bundle inside it rather
# than one an earlier install took over the air.
BUILD_NO=$(date +%s)
# The number a release from this commit has, for the app, its extensions and the page in it alike.
MAYORLY_VERSION=$(node scripts/version.mjs)
export MAYORLY_VERSION

if [ -n "${IOS_SIM:-}" ]; then
  SIM=$(xcrun simctl list devices booted | awk -F'[()]' '/Booted/ {print $2; exit}')
  [ -n "$SIM" ] || { echo "ship-ios: boot a simulator first (open -a Simulator)" >&2; exit 1; }
  xcodebuild -quiet -packageAuthorizationProvider netrc -project "$PROJECT" -scheme App -configuration Debug -sdk iphonesimulator \
    -destination "platform=iOS Simulator,id=$SIM" -derivedDataPath "$DERIVED" \
    CURRENT_PROJECT_VERSION="$BUILD_NO" MARKETING_VERSION="$MAYORLY_VERSION" MAIN_VITE_API_URL="$MAYORLY_API" build
  APP="$DERIVED/Build/Products/Debug-iphonesimulator/App.app"
  xcrun simctl install "$SIM" "$APP"
  xcrun simctl launch "$SIM" app.mayorly >/dev/null
  echo "ship-ios: installed and launched in the booted simulator"
  exit 0
fi

# The team: the one in the Apple Development certificate Xcode made for your Apple ID.
TEAM=${IOS_TEAM:-}
if [ -z "$TEAM" ]; then
  TEAM=$(security find-certificate -a -c "Apple Development" -p 2>/dev/null \
    | openssl x509 -noout -subject -nameopt multiline 2>/dev/null \
    | awk -F' = ' '/organizationalUnitName/ {print $2; exit}')
fi
if [ -z "$TEAM" ]; then
  echo "ship-ios: no Apple Development certificate in the keychain." >&2
  echo "  Open Xcode, Settings, Accounts, add your Apple ID, then run this again." >&2
  exit 1
fi

# The phone: paired, and reachable now over USB or Wi-Fi.
JSON=$(mktemp)
xcrun devicectl list devices --json-output "$JSON" >/dev/null 2>&1 || true
PICK=$(python3 - "$JSON" "${IOS_DEVICE:-}" <<'PY'
import json, sys
want = sys.argv[2].lower()
try:
    devices = json.load(open(sys.argv[1]))["result"]["devices"]
except Exception:
    devices = []
for d in devices:
    hw, cp, dp = d.get("hardwareProperties", {}), d.get("connectionProperties", {}), d.get("deviceProperties", {})
    # Xcode 27 lists the simulators here too, as paired iPhones; only a real phone will do.
    if hw.get("platform") != "iOS" or hw.get("reality") == "simulated" or cp.get("pairingState") != "paired":
        continue
    name = dp.get("name", "")
    if want and want not in (name.lower(), d.get("identifier", "").lower(), hw.get("udid", "").lower()):
        continue
    if cp.get("tunnelState") == "unavailable" and not want:
        continue
    print(d["identifier"], hw.get("udid", ""), name)
    break
PY
)
rm -f "$JSON"
if [ -z "$PICK" ]; then
  echo "ship-ios: no paired iPhone can be reached. Unlock it, keep it on the same Wi-Fi (or plug it in), and try again." >&2
  exit 1
fi
DEVICE=$(echo "$PICK" | awk '{print $1}')
UDID=$(echo "$PICK" | awk '{print $2}')
if [ "${IOS_FORCE:-1}" != 0 ]; then
  node scripts/ios-force.mjs
  PROJECT=mobile/ios/App/Force.xcodeproj
  DERIVED=mobile/ios/DerivedData/force
fi
echo "ship-ios: building for $(echo "$PICK" | cut -d' ' -f3-) with team $TEAM"

xcodebuild -quiet -packageAuthorizationProvider netrc -project "$PROJECT" -scheme App -configuration Release \
  -destination "id=$UDID" -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic CURRENT_PROJECT_VERSION="$BUILD_NO" MARKETING_VERSION="$MAYORLY_VERSION" MAIN_VITE_API_URL="$MAYORLY_API" build
APP="$DERIVED/Build/Products/Release-iphoneos/App.app"
[ -d "$APP" ] || { echo "ship-ios: the build made no App.app" >&2; exit 1; }
node scripts/check.mjs --still "$WHAT" || { echo "ship-ios: this folder went on while the app was built, so that build is not installed" >&2; exit 1; }

xcrun devicectl device install app --device "$DEVICE" "$APP" >/dev/null
xcrun devicectl device process launch --device "$DEVICE" app.mayorly >/dev/null 2>&1 || \
  echo "ship-ios: installed. If it did not open, trust the developer once: Settings, General, VPN & Device Management."
echo "ship-ios: Mayorly installed on the phone"
