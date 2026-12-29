#!/usr/bin/env bash
# On GitHub alone: one of Mayorly's apps for Apple's other screens, just built, opened in a simulator with made-up tasks
# (SmallSample in mobile/apple/Shared/SmallStore.swift), a page and a moment of it at a time. Each has to draw something
# and still be there some seconds later.
#   bash scripts/small-open.sh watchOS path/MayorlyWatch.app app.mayorly.watchkitapp looks focus:0 rest:0 signin:0
# The pictures go into the folder named fourth. With TELL=1 they are said as annotations too, small and in pieces: a public
# repository's artifacts need a sign-in to read, its annotations do not. scripts/small-seen.py puts them together again.
set -euo pipefail
system=$1 app=$2 id=$3 out=$4
shift 4
tmp=${RUNNER_TEMP:?for GitHub runners alone}
mkdir -p "$out"

case $system in watchOS) family='Apple Watch' ;; visionOS) family='Apple Vision' ;; *) family=iPhone ;; esac
newest() {
  xcrun simctl list runtimes -j | jq -r --arg s "$system " --arg f "$family" '[.runtimes[] | select(.isAvailable and (.name | startswith($s)))]
    | sort_by(.version | split(".") | map(tonumber)) | last // empty
    | "\(.identifier) \([.supportedDeviceTypes[] | select(.productFamily == $f)] | last | .identifier)"'
}
if [ -z "$(newest)" ]; then
  echo "::notice title=$system::No simulator here, so it is fetched."
  xcodebuild -downloadPlatform "$system" > "$tmp/platform.log" 2>&1 || { tail -5 "$tmp/platform.log"; exit 1; }
fi
read -r runtime kind <<< "$(newest)"
echo "$runtime $kind"
device=$(xcrun simctl create "Mayorly $system" "$kind" "$runtime")
trap 'xcrun simctl shutdown "$device" > /dev/null 2>&1 || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b > /dev/null
xcrun simctl install "$device" "$app"

# How many colours there are in a picture. Where nothing was drawn it is a handful.
colours() {
  sips -Z 64 -s format bmp "$1" --out "$tmp/small.bmp" > /dev/null 2>&1 && python3 - "$tmp/small.bmp" <<'PY'
import struct, sys
b = open(sys.argv[1], 'rb').read()
at, = struct.unpack_from('<I', b, 10)
w, h = struct.unpack_from('<ii', b, 18)
step = struct.unpack_from('<H', b, 28)[0] // 8
row = (w * step + 3) // 4 * 4
print(len({b[at + y * row + x * step:at + y * row + x * step + 3] for y in range(abs(h)) for x in range(w)}))
PY
}

said=0
tell() {
  local small= edge quality piece i=0 n text is
  # Of a room, the part with the windows in it.
  if [ "$system" = visionOS ]; then
    is=$(sips -g pixelWidth "$1" | awk '/pixelWidth/ { print $2 }')
    sips -c $((is * 30 / 100)) $((is * 42 / 100)) "$1" --out "$tmp/part.png" > /dev/null 2>&1 && set -- "$tmp/part.png" "$2"
  fi
  # Only ever made smaller: a watch's is as small as it gets by itself.
  is=$(sips -g pixelWidth -g pixelHeight "$1" | awk '/pixel/ { if ($2 > m) m = $2 } END { print m }')
  for edge in 900 700 500 400; do for quality in 45 30; do
    [ "$edge" -lt "$is" ] || edge=$is
    sips -Z "$edge" -s format heic -s formatOptions "$quality" "$1" --out "$tmp/small.pic" > /dev/null 2>&1 ||
      sips -Z "$edge" -s format jpeg -s formatOptions "$quality" "$1" --out "$tmp/small.pic" > /dev/null 2>&1 || return 0
    [ "$(stat -f %z "$tmp/small.pic")" -gt 13000 ] || { small=1; break 2; }
  done; done
  [ -n "$small" ] || return 0
  text=$(base64 -i "$tmp/small.pic" | tr -d '\n')
  n=$(((${#text} + 3499) / 3500))
  while [ "$i" -lt "$n" ]; do
    piece=${text:$((i * 3500)):3500}
    # Ten of a kind for a step is all GitHub keeps.
    case $((said / 10)) in 0) kind=notice ;; 1) kind=warning ;; 2) kind=error ;; *) return 0 ;; esac
    i=$((i + 1)) said=$((said + 1))
    echo "::$kind title=look $2 $i/$n::$piece"
  done
}

first=30
# The iPhone's welcome comes once the keychain was asked, and a build with nothing signed has none, which takes its time.
stays=5; [ "$system" != iOS ] || stays=25
for look in "$@"; do
  sample=${look%%:*} page=${look#*:} pid=
  for attempt in 1 2 3 4 5; do
    pid=$(SIMCTL_CHILD_MAYORLY_SAMPLE=$sample SIMCTL_CHILD_MAYORLY_PAGE=$page xcrun simctl launch --terminate-running-process "$device" "$id" 2> "$tmp/launch.log" | sed -n 's/^.*: //p') || true
    [ -z "$pid" ] || break
    sleep 10
  done
  [ -n "$pid" ] || { echo "::error title=$system::It does not open: $(tail -2 "$tmp/launch.log" | tr '\n' ' ')"; exit 1; }
  picture="$out/$system-$sample-$page.png" drawn=
  # A simulator that has only just begun takes its time over the first one: a minute and more, on a runner with a lot to do.
  for attempt in $(seq "$first"); do
    sleep 6
    xcrun simctl io "$device" screenshot "$picture" > /dev/null 2>&1 || continue
    if [ "$(colours "$picture")" -gt 12 ]; then drawn=1; break; fi
  done
  first=8
  sleep "$stays"
  if ! kill -0 "$pid" 2> /dev/null; then
    crash=$(find ~/Library/Logs/DiagnosticReports -name 'Mayorly*' -newer "$tmp/launch.log" 2> /dev/null | head -1)
    echo "::error title=$system::It opened on $look and went away. $([ -z "$crash" ] || grep -m 12 -E '"(type|signal|reason|symbol|sourceFile)"' "$crash" | tr -d '\n' | cut -c1-1500)"
    exit 1
  fi
  if [ -z "$drawn" ]; then
    echo "::error title=$system::Nothing is drawn on $look."
    [ -z "${TELL:-}" ] || tell "$picture" "$system-$sample-$page"
    exit 1
  fi
  # Once more, as it is by now.
  xcrun simctl io "$device" screenshot "$picture" > /dev/null 2>&1 || true
  echo "$look is drawn, and it stays."
  [ -z "${TELL:-}" ] || tell "$picture" "$system-$sample-$page"
done
