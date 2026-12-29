#!/usr/bin/env bash
# On GitHub alone (.github/workflows/web.yml): runs the server's image beside an empty database, as on Railway, and opens
# Mayorly in Chrome at the size of a phone and of a computer. Pictures of what was there go to dist/web-pages.
#   bash scripts/web-open.sh <image>
set -euo pipefail
image=$1
tmp=${RUNNER_TEMP:?for GitHub runners alone}
out=dist/web-pages
at=http://127.0.0.1:8080
mkdir -p "$out"

# The runner has a database that is not started.
sudo systemctl start postgresql
sudo -u postgres psql -qc "CREATE USER mayorly PASSWORD 'mayorly'" -c 'CREATE DATABASE mayorly OWNER mayorly'
docker run --detach --name mayorly --network host \
  --env PORT=8080 --env DATABASE_URL=postgres://mayorly:mayorly@127.0.0.1:5432/mayorly \
  --env JWT_SECRET="$(openssl rand -hex 32)" --env PUBLIC_URL="$at" "$image" > /dev/null
trap 'code=$?; [ "$code" = 0 ] || docker logs --tail 40 mayorly; docker rm -f mayorly > /dev/null' EXIT
up=
for _ in {1..60}; do if curl -fsS -m 5 "$at/health" > "$tmp/health.json" 2> /dev/null; then up=1; break; fi; sleep 1; done
[ -n "$up" ] || { echo 'error: the server did not come up'; exit 1; }
cat "$tmp/health.json"; echo

for path in / /privacy /terms /premium /app/ /app/manifest.webmanifest /app/sw.js; do
  curl -fsS -m 10 -o /dev/null -w "%{http_code} %{size_download} bytes $path\n" "$at$path" || { echo "error: $path does not answer"; exit 1; }
done

# <name> <width> <height> <address> <words that have to be on it>
look() {
  local name=$1 width=$2 height=$3 url=$4 words=$5
  local chrome=(google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars "--window-size=$width,$height" --virtual-time-budget=15000 "--user-data-dir=$tmp/chrome-$name" --enable-logging=stderr)
  timeout 90 "${chrome[@]}" --dump-dom "$url" > "$tmp/$name.html" 2> "$tmp/$name.log" || true
  timeout 90 "${chrome[@]}" "--screenshot=$out/$name.png" "$url" > /dev/null 2>&1 || true
  if grep -E 'CONSOLE.*(Uncaught|Refused to|Content Security Policy)' "$tmp/$name.log"; then echo "error: $name: the page says that something is wrong"; exit 1; fi
  grep -qE "$words" "$tmp/$name.html" || { echo "error: $name: none of these words are there: $words"; head -c 1500 "$tmp/$name.html"; exit 1; }
  echo "$name opens"
}
look phone 390 844 "$at/app/?demo" 'Capture a task|Ledgers'
look computer 1440 900 "$at/app/?demo&tab=calendar" 'Ledgers|Calendar'
look first 390 844 "$at/app/?fresh" 'Welcome to Mayorly|Which parts does your life have|Go on without'
look home 1440 900 "$at/" 'The only to-do app you will ever need'
echo 'Mayorly opens in a browser.'
