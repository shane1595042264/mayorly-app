#!/usr/bin/env bash
# On GitHub alone: starts an Android emulator with nothing on a screen, installs the APK that was just built, opens it,
# and looks whether Mayorly is drawn and still there half a minute later.
#   bash scripts/android-open.sh dist/android/Mayorly-0.3.0.apk
set -euxo pipefail
apk=$1
tmp=${RUNNER_TEMP:?for GitHub runners alone}
# The runner has the tools, but not all of them where a command is looked for.
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
# One tool would write the made up phone under .config, the other looks for it under .android: here for both.
export ANDROID_AVD_HOME="$tmp/avd"
mkdir -p "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
image='system-images;android-36;google_apis;x86_64'
# `yes` is stopped by the end of who reads it, which is no failure.
(yes || true) | sdkmanager --licenses > /dev/null
sdkmanager --install emulator platform-tools "$image" > "$tmp/sdk.log" 2>&1 || { tail -30 "$tmp/sdk.log"; exit 1; }
echo no | avdmanager create avd -n mayorly -k "$image" --force
emulator -avd mayorly -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader > "$tmp/emulator.log" 2>&1 &
trap 'code=$?; [ "$code" = 0 ] || tail -20 "$tmp/emulator.log"; adb emu kill || true' EXIT
timeout 180 adb wait-for-device
{ set +x; } 2>/dev/null
timeout 300 bash -c 'until adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; do sleep 2; done'
set -x
adb shell input keyevent 82
# The package service answers a little later than the screen.
for attempt in {1..10}; do adb install -r "$apk" && break; sleep 6; done
adb logcat -c || true
adb shell am start -W -n app.mayorly/.MainActivity
pid=$(adb shell pidof -s app.mayorly)
test -n "$pid"

drawn() {
  adb shell uiautomator dump /sdcard/screen.xml > /dev/null 2>&1 &&
    adb exec-out cat /sdcard/screen.xml > "$tmp/screen.xml" &&
    grep -Eiq 'Which parts does your life have|Go on without|Welcome to Mayorly|Capture a task|Ledgers' "$tmp/screen.xml"
}
seen() { grep -oE 'text="[^"]+"' "$tmp/screen.xml" | head -40 || true; }
ok=
for attempt in {1..20}; do if drawn; then ok=1; break; fi; sleep 3; done
[ -n "$ok" ] || { echo 'Mayorly is not drawn. On the screen:'; seen; adb logcat -d -t 60 '*:E' || true; exit 1; }
sleep 30
adb logcat -b crash -d > "$tmp/crash.log"
if grep -Eq 'app\.mayorly|FATAL EXCEPTION|Fatal signal' "$tmp/crash.log"; then cat "$tmp/crash.log"; exit 1; fi
test "$(adb shell pidof -s app.mayorly)" = "$pid"
drawn || { echo 'Mayorly is gone from the screen. On it:'; seen; exit 1; }
echo 'Mayorly starts and stays.'
