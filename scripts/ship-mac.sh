#!/bin/sh
# Ship to this Mac: build Mayorly.app, put it in /Applications, relaunch it.
# The whole release step for a one-person product, where every push is prod.
#   npm run ship:mac
set -eu
cd "$(dirname "$0")/.."

# Nothing is installed that is not proven: every test, the types and a stream in a real browser engine, on this very commit
# (scripts/check.mjs; a moment where the push has proven it already). On 2026-12-31 an install that had run no test at all put
# a fault on this Mac. What is in no commit is in no proof either, but for package.json's own lines of scripts.
LOOSE=$(git status --porcelain --untracked-files=no | grep -v ' package.json$' || true)
if [ -n "$LOOSE" ]; then
  echo "ship-mac: these changes are in no commit, so nothing proves them. Commit them first:" >&2
  echo "$LOOSE" >&2
  exit 1
fi
node scripts/check.mjs --commit HEAD || { echo "ship-mac: not proven, so nothing was built and nothing installed" >&2; exit 1; }

case "$(uname -m)" in
  arm64) FLAG=--arm64 ;;
  *) FLAG=--x64 ;;
esac

# A Developer ID certificate (CSC_NAME or CSC_LINK) signs for real. Without one, the local
# certificate from scripts/local-cert.sh gives every build the same identity, so the keychain's
# Always Allow for safeStorage holds across ships; without that too, the build is ad-hoc signed
# and the prompt returns after every ship. See docs/release.md.
if [ -n "${CSC_NAME:-}${CSC_LINK:-}" ]; then SIGN="-c.mac.hardenedRuntime=true"
elif DEVID=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1) && [ -n "$DEVID" ]; then
  # The founder's Developer ID (in the keychain since 2026-12-02): electron-builder wants the name
  # without its "Developer ID Application: " prefix.
  export CSC_NAME="${DEVID#Developer ID Application: }"; SIGN="-c.mac.hardenedRuntime=true"
elif security find-identity -v -p codesigning | grep -q '"Mayorly Local"'; then SIGN="-c.mac.identity=Mayorly Local"
else SIGN="-c.mac.identity=-"; fi
echo "ship-mac: signing with ${SIGN#-c.mac.}"

# macOS keeps a list of every app it has seen, by its bundle id, and Spotlight, a mayorly:// link and "open Mayorly" go
# by it. The build is a second Mayorly.app of the same id, and one opened from dist/ is an old build before long. So once
# it is installed, and before the next one is made, it is taken off that list and off the disk.
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
unfind() {
  for a in "$PWD"/dist/mac/Mayorly.app "$PWD"/dist/mac-arm64/Mayorly.app; do
    [ -d "$a" ] || continue
    "$LSREGISTER" -u "$a" >/dev/null 2>&1 || true
    rm -rf "$a"
  done
}

unfind
rm -rf dist/mac dist/mac-arm64
# The same number a release from this commit has.
MAYORLY_VERSION=$(node scripts/version.mjs)
export MAYORLY_VERSION
echo "ship-mac: Mayorly $MAYORLY_VERSION"
npm run build
npx electron-builder --mac dir "$FLAG" "$SIGN" --publish never -c.extraMetadata.version="$MAYORLY_VERSION"
APP=$(ls -d dist/mac*/Mayorly.app 2>/dev/null | head -1)
[ -n "$APP" ] || { echo "ship-mac: no Mayorly.app under dist/"; exit 1; }

# Quit whatever holds the single-instance lock: the installed app, or a dev instance of this checkout.
# Wait until it is really gone; a new instance started while the old one is still quitting
# loses the lock and exits, leaving the old build running from a bundle that no longer exists.
running() { pgrep -f "Mayorly.app/Contents/MacOS/Mayorly|electron-vite dev|Mayorly/node_modules/electron/dist/Electron.app" >/dev/null 2>&1; }
# Work that one AI handed to another (Orchestrator mode) stops for good as the app quits: wait for a moment without any.
# After an hour it gives up and changes nothing. SHIP_NOW=1 goes ahead.
WORK="$HOME/Library/Application Support/Mayorly/team.json"
runs() { grep -q '"state": *"runs"' "$WORK" 2>/dev/null; }
# Looked at twice: Mayorly writes that file anew each time, and in the middle of that it is empty.
working() { [ -z "${SHIP_NOW:-}" ] && running && { runs || { sleep 1; runs; }; }; }
if working; then
  echo "ship-mac: built. AIs are at work in Mayorly; it is installed as soon as they are through"
  LEFT=1200
  while working; do
    LEFT=$((LEFT - 1))
    [ "$LEFT" -gt 0 ] || { echo "ship-mac: they are still at work after an hour; nothing was installed" >&2; exit 1; }
    sleep 3
  done
fi

# A release the app has downloaded is installed by Squirrel's ShipIt as the app quits, which would
# put that older build over this one, or race the copy below. Drop it before quitting, and again
# after in case a download finished in between; the app fetches a newer release again by itself.
unstage() { launchctl remove app.mayorly.ShipIt 2>/dev/null || true; rm -rf "$HOME/Library/Caches/app.mayorly.ShipIt"; }
unstage
osascript -e 'quit app "Mayorly"' 2>/dev/null || true
pkill -f "Mayorly.app/Contents/MacOS/Mayorly" 2>/dev/null || true
pkill -f "electron-vite dev" 2>/dev/null || true
pkill -f "Mayorly/node_modules/electron/dist/Electron.app" 2>/dev/null || true
for _ in $(seq 1 40); do running || break; sleep 0.25; done
if running; then
  echo "ship-mac: the old instance did not quit in 10 s; killing it"
  pkill -9 -f "Mayorly.app/Contents/MacOS/Mayorly|electron-vite dev|Mayorly/node_modules/electron/dist/Electron.app" 2>/dev/null || true
  sleep 1
fi

unstage
rm -rf /Applications/Mayorly.app
ditto "$APP" /Applications/Mayorly.app
open -a /Applications/Mayorly.app
for _ in $(seq 1 40); do pgrep -f "/Applications/Mayorly.app/Contents/MacOS/Mayorly" >/dev/null 2>&1 && break; sleep 0.25; done
if pgrep -f "/Applications/Mayorly.app/Contents/MacOS/Mayorly" >/dev/null 2>&1; then
  # Only now: had the copy gone wrong, the build in dist/ would be the one good one. The next build makes it anew.
  unfind
  echo "ship-mac: /Applications/Mayorly.app installed and launched"
  # And that it is well: this version, still up, nothing wrong in its log, the browser's extension heard.
  node scripts/installed.mjs "$MAYORLY_VERSION"
else
  echo "ship-mac: installed, but the app is not running; check the log in the data folder" >&2
  exit 1
fi
