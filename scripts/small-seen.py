#!/usr/bin/env python3
"""The pictures small-open.sh said as annotations, put together again: python3 scripts/small-seen.py <run id> <folder>"""
import base64, collections, json, os, re, sys, urllib.request

def get(path):
    asked = urllib.request.Request('https://api.github.com/repos/shane1595042264/mayorly-app' + path, headers={'User-Agent': 'mayorly'})
    return json.load(urllib.request.urlopen(asked, timeout=30))

run, folder = sys.argv[1:3]
os.makedirs(folder, exist_ok=True)
pieces = collections.defaultdict(dict)
for job in get(f'/actions/runs/{run}/jobs?per_page=50')['jobs']:
    for page in (1, 2):
        for note in get(f"/check-runs/{job['id']}/annotations?per_page=50&page={page}"):
            m = re.fullmatch(r'look (\S+) (\d+)/(\d+)', note.get('title') or '')
            if m:
                pieces[m[1], int(m[3])][int(m[2])] = note['message'].strip()
for (name, n), got in pieces.items():
    if len(got) < n:
        print(name, 'has', len(got), 'of', n)
        continue
    data = base64.b64decode(''.join(got[i] for i in range(1, n + 1)))
    at = os.path.join(folder, name + ('.jpg' if data[:2] == b'\xff\xd8' else '.heic'))
    open(at, 'wb').write(data)
    print(at, len(data))
