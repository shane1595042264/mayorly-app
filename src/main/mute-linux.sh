# Keep the output itself. The default can change while the screen is black.
export LC_ALL=C
umask 077
note=$1

output() {
  if sink=$(timeout 1 pactl get-default-sink 2>/dev/null) && [ -n "$sink" ]; then
    tool=pactl
    return
  fi
  tool=wpctl
  sink=$(timeout 1 wpctl inspect @DEFAULT_AUDIO_SINK@ | sed -n 's/^ *node.name = "\(.*\)"/\1/p;s/^ *\* node.name = "\(.*\)"/\1/p' | head -1)
  [ -n "$sink" ]
}

# WirePlumber numbers can be reused. Resolve the saved name again before restoring.
state() {
  if [ "$tool" = pactl ]; then
    status=$(timeout 1 pactl get-sink-mute "$sink") || return 1
    case "$status" in
      'Mute: yes') muted=1 ;;
      'Mute: no') muted=0 ;;
      *) return 1 ;;
    esac
  elif [ "$tool" = wpctl ]; then
    id=$(timeout 1 wpctl status -n | awk -v sink="$sink" '{
      for (i=2; i<=NF; i++) if ($i==sink && $(i-1) ~ /^[0-9]+\.$/) {print int($(i-1)); exit}
    }')
    [ -n "$id" ] || return 1
    status=$(timeout 1 wpctl get-volume "$id") || return 1
    case "$status" in
      *'[MUTED]'*) muted=1 ;;
      Volume:*) muted=0 ;;
      *) return 1 ;;
    esac
  else
    return 1
  fi
}

set_mute() {
  if [ "$tool" = pactl ]; then
    timeout 1 pactl set-sink-mute "$sink" "$1"
  else
    timeout 1 wpctl set-mute "$id" "$1"
  fi
}

take() {
  [ ! -f "$note" ] && output && state || return 1
  if [ "$muted" = 1 ]; then
    echo '{"on":"before"}'
    return
  fi
  printf '%s %s\n' "$tool" "$sink" > "$note" && set_mute 1 || return 1
  echo '{"on":"muted"}'
}

restore() {
  [ -f "$note" ] || return 0
  read -r tool sink < "$note" && state || return 1
  if [ "$muted" = 1 ]; then set_mute 0 || return 1; fi
  rm -f -- "$note"
}

# A broken pipe must not stop the restore when the parent dies.
trap '' PIPE
trap 'restore' EXIT
trap 'exit' HUP INT TERM
if [ -f "$note" ]; then
  restore || exit 1
  echo '{"off":"back"}'
fi
while read -r line; do
  case "$line" in
    on) take || echo '{"on":"cannot"}' ;;
    off)
      if restore; then echo '{"off":"back"}'
      else echo '{"off":"away"}'; exit 1
      fi ;;
  esac
done
