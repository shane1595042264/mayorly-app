# Address the unique bus owner, so a player opened later never gets Play.
bus() {
  gdbus call --session --timeout 2 --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method "org.freedesktop.DBus.$@"
}
player() {
  gdbus call --session --timeout 2 --dest "$owner" --object-path /org/mpris/MediaPlayer2 --method "$@"
}
get() {
  player org.freedesktop.DBus.Properties.Get org.mpris.MediaPlayer2.Player "$1"
}
track() {
  get Metadata | sed -n "s/.*'mpris:trackid': <objectpath '\([^']*\)'>.*/\1/p"
}

held=''
pause() {
  for name in $(bus ListNames | grep -oE 'org\.mpris\.MediaPlayer2\.[A-Za-z0-9_.-]+'); do
    owner=$(bus GetNameOwner "$name" | cut -d "'" -f 2)
    [ -n "$owner" ] && [ "$(get PlaybackStatus)" = "(<'Playing'>,)" ] || continue
    trackId=$(track)
    if player org.mpris.MediaPlayer2.Player.Pause >/dev/null; then
      held="$held $owner,$trackId"
      printf '{"paused":"%s"}\n' "$name"
    fi
  done
}
resume() {
  for pair in $held; do
    owner=${pair%,*}
    [ "$(get PlaybackStatus)" = "(<'Paused'>,)" ] || continue
    [ "$(track)" = "${pair#*,}" ] || continue
    player org.mpris.MediaPlayer2.Player.Play >/dev/null && echo '{"played":true}'
  done
}

trap '' PIPE
trap 'resume' EXIT
trap 'exit' HUP INT TERM
while read -r line; do
  if [ "$line" = pause ]; then pause; fi
done
