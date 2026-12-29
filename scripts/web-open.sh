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

# One browser with nothing in it, as whoever comes for the first time has it; scripts/web-look.mjs does the looking.
google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --remote-debugging-port=9333 "--user-data-dir=$tmp/chrome" about:blank > "$tmp/chrome.log" 2>&1 &
browser=$!
node scripts/web-look.mjs 9333 "$at" "$out"
# And with no server at all: it opens out of what the first visit left there.
docker stop --time 5 mayorly > /dev/null
node scripts/web-look.mjs 9333 "$at" "$out" --offline
kill "$browser"
echo 'Mayorly opens in a browser.'
