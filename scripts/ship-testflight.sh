#!/bin/sh
# Ship the iPhone app to TestFlight: build the web layer, archive the iOS app for distribution,
# and upload it to App Store Connect, where the testers' TestFlight app picks it up once Apple has
# processed it (and, for the external group, once Beta App Review has passed this version).
#
#   npm run ship:testflight
#
# Signing and the upload go through the Apple ID in Xcode (Settings, Accounts), the paid team
# 88FX7T6985 (docs/phone.md). The build number is the time, so every upload is higher than the last.
# After this, pushes to main still reach every phone over the air (src/phone/updater.ts); only a
# change to the native shell needs a new upload.
set -eu
cd "$(dirname "$0")/.."

# Nothing goes out to testers that is not proven (scripts/check.mjs).
WHAT=$(git rev-parse HEAD)
node scripts/check.mjs --install || { echo "ship-testflight: not proven, so nothing was built and nothing uploaded" >&2; exit 1; }

TEAM=${IOS_TEAM:-88FX7T6985}
npm run phone:build
# The watch's native client uses the same API as the phone's production page.
MAYORLY_API=$(node --input-type=module -e 'import { loadEnv } from "vite"; process.stdout.write(loadEnv("production", process.cwd(), "MAIN_VITE_API_URL").MAIN_VITE_API_URL ?? "")')
npx cap sync ios >/dev/null
PROJECT=mobile/ios/App/App.xcodeproj
OUT=mobile/ios/DerivedData/testflight
BUILD_NO=$(date +%s)
MAYORLY_VERSION=$(node scripts/version.mjs)
export MAYORLY_VERSION
rm -rf "$OUT"
mkdir -p "$OUT"

xcodebuild -quiet -packageAuthorizationProvider netrc -project "$PROJECT" -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$OUT/Mayorly.xcarchive" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic CURRENT_PROJECT_VERSION="$BUILD_NO" MARKETING_VERSION="$MAYORLY_VERSION" MAIN_VITE_API_URL="$MAYORLY_API" archive

node scripts/check.mjs --still "$WHAT" || { echo "ship-testflight: this folder went on while the app was built, so that build is not uploaded" >&2; exit 1; }

cat > "$OUT/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST

xcodebuild -quiet -exportArchive -archivePath "$OUT/Mayorly.xcarchive" -exportOptionsPlist "$OUT/ExportOptions.plist" \
  -exportPath "$OUT/export" -allowProvisioningUpdates
echo "ship-testflight: $MAYORLY_VERSION, build $BUILD_NO uploaded; App Store Connect processes it in a few minutes"
