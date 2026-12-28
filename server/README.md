# mayorly-api

The sync server. It knows no rules of the product. It verifies a Google sign-in, hands out a session token, and keeps one state document per account with a revision number. Last writer wins: a `PUT` carries the revision it was based on and gets `409` with the winning document if someone else wrote first.

| | |
|---|---|
| `POST /auth/google` | `{ credential }` (a Google ID token) → `{ token, user }` |
| `GET /auth/me` | the signed-in user |
| `POST /auth/refresh` | a fresh 30 days for the same session → `{ token }` |
| `GET /auth/sessions` | the devices signed in and the assistants connected → `{ devices, assistants }`; a device says what it is in `X-Mayorly-Device` |
| `DELETE /auth/sessions/:id` | signs one device out, or lets one assistant go |
| `POST /auth/signout`, `POST /auth/signout-all` | ends this session; ends all of them, the assistants' too |
| `GET /sync/state?have=N` | `{ revision, state, updatedAt, device, bytes, takes }`, or `unchanged: true` without the state when `N` is current; packed for whoever accepts gzip |
| `PUT /sync/state` | `{ baseRevision, state, device }`, as it is or with `Content-Encoding: gzip` → `{ revision, bytes, takes }` or `409 { revision, state }`; `413` past `takes.bytes`, 32 MB unpacked |
| `GET /cal/feed` | `{ token }`, null when the account has no feed address |
| `POST /cal/feed` | makes the feed token if there is none → `{ token }` |
| `POST /cal/feed/rotate` | a fresh token; the old address stops working → `{ token }` |
| `DELETE /cal/feed` | drops the token |
| `GET /cal/:token.ics` | public: the plan and the events made in Mayorly as an iCalendar feed, for Google to subscribe to |
| `POST /mcp` | the Mayorly connector: a remote MCP server for Claude, ChatGPT and other agents, behind its own OAuth (`/.well-known/*`, `/oauth/*`); see `docs/connector.md` |
| `POST /crash` | a crash report from an app whose person said yes: `{ version, commit, platform, name, stack }`, of which only the kind of error and the stack's frames are kept, for 90 days |
| `GET /crash` | admins: what has crashed, grouped by version and stack, with a count |
| `GET /health` | pings the database → `{ ok, commit }` |
| `GET /health/deep` | writes and reads a row → how long it took, the pool's queue; `503` when it could not |

Runs on Railway from the `Dockerfile`; the tables are created on boot. Environment: see `.env.example`. The server bundles `../src/core` (the connector writes through its `reduce()`), so the image is built from a staged copy of both: `npm run deploy` stages them and runs `railway up`. Deploy again whenever `src/core` changes.

```
cd server && npm install && npm run dev
npm test        # PGlite, no database needed
npm run deploy  # to Railway, RAILWAY_API_TOKEN from ../.env.local
npm run history -- <account id or email>   # its last 30 days, and one put back (../docs/operations.md)
```

How to see whether it is up, its backups, its limits and what to do when something breaks: `../docs/operations.md`.
