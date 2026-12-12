# mayorly-api

The sync server. It knows no rules of the product. It verifies a Google sign-in, hands out a session token, and keeps one state document per account with a revision number. Last writer wins: a `PUT` carries the revision it was based on and gets `409` with the winning document if someone else wrote first.

| | |
|---|---|
| `POST /auth/google` | `{ credential }` (a Google ID token) → `{ token, user }` |
| `GET /auth/me` | the signed-in user |
| `GET /sync/state?have=N` | `{ revision, state, updatedAt, device }`, or `unchanged: true` when `N` is current |
| `PUT /sync/state` | `{ baseRevision, state, device }` → `{ revision }` or `409 { revision, state }` |
| `GET /cal/feed` | `{ token }`, null when the account has no feed address |
| `POST /cal/feed` | makes the feed token if there is none → `{ token }` |
| `POST /cal/feed/rotate` | a fresh token; the old address stops working → `{ token }` |
| `DELETE /cal/feed` | drops the token |
| `GET /cal/:token.ics` | public: the plan and the events made in Mayorly as an iCalendar feed, for Google to subscribe to |
| `POST /mcp` | the Mayorly connector: a remote MCP server for Claude, ChatGPT and other agents, behind its own OAuth (`/.well-known/*`, `/oauth/*`); see `docs/connector.md` |
| `GET /health` | pings the database |

Runs on Railway from the `Dockerfile`; the tables are created on boot. Environment: see `.env.example`. The server bundles `../src/core` (the connector writes through its `reduce()`), so the image is built from a staged copy of both: `npm run deploy` stages them and runs `railway up`. Deploy again whenever `src/core` changes.

```
cd server && npm install && npm run dev
npm test        # PGlite, no database needed
npm run deploy  # to Railway, RAILWAY_API_TOKEN from ../.env.local
```
