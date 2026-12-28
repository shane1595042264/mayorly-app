// mayorly-api's settings on Railway: build with the Dockerfile at the root of what `npm run deploy`
// uploads, a deploy is live once /health answers, and whatever ends the server starts it again. These
// were in server/railway.toml (Config as Code), which Railway stops reading on 2027-01-01.
//
// Railway reads this file only when it is applied, never during a deploy. scripts/deploy.mjs plans
// it before every upload and stops when the plan would change anything; `npm run deploy -- --settings`
// applies it, and `npm run deploy -- --dry-run` only shows the plan. A deploy setting changed on
// Railway's dashboard and not written here shows in that plan going back to Railway's default, so
// change settings here. It is the partial named below, so it owns the mayorly-api service and
// nothing else: the Postgres database in the same project is left alone, and with variables
// unmanaged so are the service's variables, its secrets. Deleting the service stops even
// `--settings`, since deploy.mjs never passes --confirm-destructive; taking a setting out of this
// file is no deletion to Railway: the plan calls it safe, and `--settings` resets it to the default.
import { defineRailway, service } from 'railway/iac'

export const partial = 'mayorly-api'

export default defineRailway((_ctx, project) =>
  project('mayorly', {
    id: 'c00688c0-26bf-4d63-8943-80ad689c9005',
    variables: { managed: false },
    resources: [
      service('mayorly-api', {
        build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
        deploy: {
          healthcheckPath: '/health',
          // However often: a server that keeps failing /health is restarted, and it fails while the database is away, so
          // three restarts were used up in some minutes and then nothing brought it back. It needs a paid plan; on
          // the free one ON_FAILURE with restartPolicyMaxRetries 10 is the most there is.
          restartPolicyType: 'ALWAYS',
          // What a server asked to stop has for it, else none: it needs 10 at most (src/stop.ts).
          drainingSeconds: 15,
          // No overlapSeconds: with two at once a change reaches only the devices held by one of them (src/live.ts).
        },
      }),
    ],
  }),
)
