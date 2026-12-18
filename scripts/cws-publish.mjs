// Publishes the extension zip to the Chrome Web Store when its version is new there, so everyone who
// installed Mayorly from the store gets it on Chrome's next update check. CI runs it on every release.
//
//   node scripts/cws-publish.mjs dist/mayorly-chrome-extension-store-<version>.zip   (manifest.json at its top)
//
// Needs, from the environment (GitHub secrets), else it says so and does nothing:
//   CWS_SERVICE_ACCOUNT  the service account's JSON key; its email is added in the developer dashboard, Account
//   CWS_PUBLISHER_ID     developer dashboard, Publisher, Settings
//   CWS_EXTENSION_ID     the store item's id (32 letters)
// The store wants a higher manifest version for every upload: bump MANIFEST.version in src/main/extension.ts.
// API: https://developer.chrome.com/docs/webstore/api (v2), https://developer.chrome.com/docs/webstore/service-accounts
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const zip = process.argv[2]
if (!zip) {
  console.error('usage: node scripts/cws-publish.mjs dist/mayorly-chrome-extension-store-<version>.zip')
  process.exit(1)
}
const { CWS_SERVICE_ACCOUNT: key, CWS_PUBLISHER_ID: publisher, CWS_EXTENSION_ID: item } = process.env
if (!key || !publisher || !item) {
  console.log('[cws] no store credentials (CWS_SERVICE_ACCOUNT, CWS_PUBLISHER_ID, CWS_EXTENSION_ID): not published')
  process.exit(0)
}

const version = JSON.parse(execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' })).version
const api = `https://chromewebstore.googleapis.com/v2/publishers/${publisher}/items/${item}`
const upload = `https://chromewebstore.googleapis.com/upload/v2/publishers/${publisher}/items/${item}:upload`

/** An access token for the service account: a signed JWT traded at Google's token endpoint. */
async function token() {
  const sa = JSON.parse(key)
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/chromewebstore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`
  const jwt = `${body}.${createSign('RSA-SHA256').update(body).sign(sa.private_key, 'base64url')}`
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  const j = await r.json()
  if (!j.access_token) throw new Error(`[cws] no token: ${r.status} ${JSON.stringify(j)}`)
  return j.access_token
}

async function call(auth, url, init = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${auth}`, ...init.headers } })
  const text = await r.text()
  if (!r.ok) throw new Error(`[cws] ${init.method ?? 'GET'} ${url.replace(/.*items\//, '')}: ${r.status} ${text}`)
  return text ? JSON.parse(text) : {}
}

const versionsOf = (rev) => (rev?.distributionChannels ?? []).map((c) => c.crxVersion)
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))

const auth = await token()
const status = await call(auth, `${api}:fetchStatus`)
const live = versionsOf(status.publishedItemRevisionStatus)
const waiting = versionsOf(status.submittedItemRevisionStatus)
// The submitted revision stays set until the next publish, whatever became of it.
const state = status.submittedItemRevisionStatus?.state ?? ''
if (live.includes(version)) {
  console.log(`[cws] ${version} is already live: nothing to do`)
  process.exit(0)
}
if (waiting.includes(version)) {
  const said = { PENDING_REVIEW: 'in review', REJECTED: 'rejected', CANCELLED: 'cancelled, back to a draft', STAGED: 'approved and staged' }[state] ?? `submitted (${state || 'state not given'})`
  console.log(`[cws] ${version} is already ${said}: nothing to do`)
  // Sent again unchanged, a rejected package would only be rejected again.
  if (state === 'REJECTED' || state === 'CANCELLED') console.log('[cws] fix it in the developer dashboard and submit it there, or bump MANIFEST.version in src/main/extension.ts')
  process.exit(0)
}
// The store takes nothing new while a review runs; cancelling it would restart the wait every time the
// version moves. So the newest version goes in with the first release after that review ends.
if (state === 'PENDING_REVIEW') {
  console.log(`[cws] ${waiting.join(', ') || 'an earlier version'} is still in review, so ${version} waits for the first release after it`)
  process.exit(0)
}

let up = await call(auth, upload, { method: 'POST', body: readFileSync(zip) })
for (let i = 0; i < 30 && /IN_PROGRESS/.test(up.uploadState ?? ''); i++) {
  await sleep(5000)
  const s = await call(auth, `${api}:fetchStatus`)
  up = { ...up, uploadState: s.lastAsyncUploadState }
}
if (!/SUCCE/.test(up.uploadState ?? '')) throw new Error(`[cws] upload of ${version}: ${JSON.stringify(up)}`)
const pub = await call(auth, `${api}:publish`, { method: 'POST' })
console.log(`[cws] ${version} uploaded and sent for review: ${JSON.stringify(pub)}`)
