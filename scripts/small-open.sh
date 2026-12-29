#!/usr/bin/env bash
# On GitHub alone: one of Mayorly's apps for Apple's screens, just built, opened in a simulator, those for the small ones with
# made-up tasks (SmallSample in mobile/apple/Shared/SmallStore.swift), a page and a moment of it at a time. Each has to draw
# something and still be there some seconds later.
#   bash scripts/small-open.sh watchOS path/MayorlyWatch.app app.mayorly.watchkitapp looks focus:0 rest:0 focus:0@40mm
# What follows an @ is a part of a device's name; without one it is the newest there is. The pictures go into the folder named
# fourth. With TELL=1 they are said as annotations too, small and in pieces: a public repository's artifacts need a sign-in to
# read, its annotations do not. scripts/small-seen.py puts them together again.
set -euo pipefail
system=$1 app=$2 id=$3 out=$4
shift 4
tmp=${RUNNER_TEMP:?for GitHub runners alone}
mkdir -p "$out" && out=$(cd "$out" && pwd)

case $system in watchOS) family='Apple Watch' ;; visionOS) family='Apple Vision' ;; *) family=iPhone ;; esac
# The newest simulator of a kind. The iPhone Duo has a system of its own beside the other iPhones', of the same version, and is
# only taken when it is asked for.
newest() {
  xcrun simctl list runtimes -j | jq -r --arg s "$system " --arg f "$family" --arg kind "$1" '[.runtimes[] | select(.isAvailable and (.name | startswith($s))) | . as $r
      | [.supportedDeviceTypes[] | select(.productFamily == $f and (if $kind == "" then (.name | contains("Duo") | not) else (.name | contains($kind)) end))]
      | select(length > 0) | { runtime: $r.identifier, version: ($r.version | split(".") | map(tonumber)), type: .[0].identifier }]
    | sort_by(.version) | last // empty | "\(.runtime) \(.type)"'
}
device= now=none
trap '[ -z "$device" ] || xcrun simctl shutdown "$device" > /dev/null 2>&1 || true' EXIT
start() {
  xcrun simctl boot "$device"
  xcrun simctl bootstatus "$device" -b > /dev/null
  # The first look takes its time in a simulator that has only just begun, a minute and more on a runner with a lot to do.
  most=240
}
# From here on it is that kind.
take() {
  local runtime type
  [ "$1" != "$now" ] || return 0
  [ -z "$device" ] || xcrun simctl shutdown "$device" > /dev/null 2>&1 || true
  if [ -z "$(newest "$1")" ] && [ -z "$(newest '')" ]; then
    echo "::notice title=$system::No simulator here, so it is fetched."
    xcodebuild -downloadPlatform "$system" > "$tmp/platform.log" 2>&1 || { tail -5 "$tmp/platform.log"; exit 1; }
  fi
  read -r runtime type <<< "$(newest "$1")"
  if [ -z "$runtime" ]; then
    [ -n "$1" ] || { echo "::error title=$system::There is no simulator for it here."; exit 1; }
    echo "::warning title=$system::There is no $1 here."
    return 1
  fi
  echo "$runtime $type"
  device=$(xcrun simctl create "Mayorly $system $1" "$type" "$runtime") now=$1
  start
  xcrun simctl install "$device" "$app"
}
# An iPhone Duo has two screens and has to be told which: `primary` is the one outside, lit while it is shut, as it begins.
shoot() {
  xcrun simctl io "$device" screenshot "$picture" > "$tmp/shot.log" 2>&1 || xcrun simctl io "$device" screenshot --display=primary "$picture" > "$tmp/shot.log" 2>&1
}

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

patience=20
if [ -n "${TELL:-}" ]; then patience=420; fi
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

# What the app said on its way, the page inside the iPhone's too, as one line for an annotation.
heard() { cat "$log" "$log.err" 2> /dev/null | grep -v '^ *$' | cut -c1-180 | "$@" | awk '{ printf "%s%%0A", $0 }' | cut -c1-3900 || true; }
has() { grep -q -E "$1" "$log" 2> /dev/null; }

# One look: it opens, draws something and is still there some seconds later. What is not so goes into `wrong`.
look_at() {
  local what=${1%@*} pid='' drawn='' end crash attempt sample page
  sample=${what%%:*} page=${what#*:} wrong=
  name="$system-$sample-$page${now:+-$now}"
  log="$out/$name.log" picture="$out/$name.png"
  [ ! -f "$picture" ] || unlink "$picture"
  : > "$log"
  : > "$log.err"
  for attempt in 1 2 3 4 5; do
    pid=$(SIMCTL_CHILD_NSUnbufferedIO=YES SIMCTL_CHILD_MAYORLY_SAMPLE=$sample SIMCTL_CHILD_MAYORLY_PAGE=$page xcrun simctl launch --terminate-running-process \
      --stdout="$log" --stderr="$log.err" "$device" "$id" 2> "$tmp/launch.log" | sed -n 's/^.*: //p') || true
    [ -z "$pid" ] || break
    sleep 10
  done
  [ -n "$pid" ] || { wrong="It does not open: $(tail -2 "$tmp/launch.log" | tr '\n' ' ')"; return 1; }
  end=$((SECONDS + most))
  while [ $SECONDS -lt $end ]; do
    sleep 5
    shoot || continue
    if [ "$(colours "$picture")" -gt 12 ]; then drawn=1; break; fi
  done
  # The iPhone's page says when all of it has come up, and on a first start the welcome is there by then. That is a second on any
  # Mac, but a simulator on GitHub takes half a minute for each question to its keychain, so it is waited for only where somebody
  # wants to see it, and never held against it: src/phone/start.test.ts is what holds the page to its seconds.
  if [ "$system" = iOS ]; then
    end=$((SECONDS + patience))
    until has '\[phone\] (all up after|did not (come up whole|start))' || [ $SECONDS -ge $end ]; do sleep 3; done
  fi
  sleep 5
  if [ -z "$drawn" ] && shoot && [ "$(colours "$picture")" -gt 12 ]; then drawn=1; fi
  if ! kill -0 "$pid" 2> /dev/null; then
    crash=$(find ~/Library/Logs/DiagnosticReports \( -name 'Mayorly*' -o -name 'App*' \) -newer "$tmp/launch.log" 2> /dev/null | head -1)
    wrong="It opened and went away. $([ -z "$crash" ] || grep -m 12 -E '"(type|signal|reason|symbol|sourceFile)"' "$crash" | tr -d '\n' | cut -c1-1500)"
    return 1
  fi
  if has '\[phone\] did not (come up whole|start)'; then wrong='Its page does not come up whole.'; return 1; fi
  if [ -z "$drawn" ]; then
    # No picture at all is a simulator without a screen, which a busy runner has now and then.
    wrong="Nothing is drawn. $([ -f "$picture" ] || tail -2 "$tmp/shot.log" | tr '\n' ' ')"
    return 1
  fi
  # Once more, as it is by now.
  shoot || true
  [ "$system" != iOS ] || echo "::notice title=$name::$(grep -o -m 1 'all up after.*' "$log" || echo 'drawn, and not all of it up yet')"
}
# What there is to see and to hear of it, for whoever is not signed in to GitHub.
show() {
  [ -n "${TELL:-}" ] || return 0
  [ ! -f "$picture" ] || tell "$picture" "$name"
  if [ "$system" = iOS ]; then
    # Those two, and what look_at said.
    said=$((said + 3))
    echo "::notice title=said first by $name::$(heard head -45)"
    echo "::notice title=said last by $name::$(heard tail -45)"
  fi
}

for look in "$@"; do
  kind=
  [ "${look%@*}" = "$look" ] || kind=${look##*@}
  # A kind this runner has none of is no reason to stop.
  take "$kind" || continue
  if ! look_at "$look"; then
    echo "::warning title=$name::$wrong Tried once more, in a simulator started anew. $(heard tail -12)"
    show
    xcrun simctl shutdown "$device" > /dev/null 2>&1 || true
    start
    look_at "$look" || { echo "::error title=$name::$wrong $(heard tail -12)"; show; exit 1; }
  fi
  most=60
  heard tail -40 | sed 's/%0A/\n/g'
  echo "$look is drawn, and it stays."
  show
done
