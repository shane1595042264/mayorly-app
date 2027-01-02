import type { Db } from './document.js'

// The schema, in steps that each run once (applySteps, on boot by db.ts). Its own module so the tests can build it in an
// in-process Postgres.
//
// A change is a new step at the end of STEPS, never an edit of one that has run anywhere: a database that has it would
// not hear of it again. Each only adds, so that the server before it runs on what it leaves (docs/operations.md, Going
// back to an earlier server), and may be as slow as it needs, since no request is taken meanwhile.

/**
 * Step 1: the tables as they were when steps came, each statement made to be safe on a database that has them. So the
 * live one, which was brought up to date by running all of this at every start, took it with nothing changed.
 */
export const SCHEMA = `
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      google_id text NOT NULL UNIQUE,
      email text NOT NULL,
      name text,
      avatar_url text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS states (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      revision integer NOT NULL DEFAULT 0,
      state jsonb NOT NULL,
      device text,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    -- How long the document is as JSON, written with it, so nobody has to unpack one to know (document.ts).
    ALTER TABLE states ADD COLUMN IF NOT EXISTS bytes integer;
    -- What an account's document was at the end of the last days it changed on, packed (history.ts).
    CREATE TABLE IF NOT EXISTS state_history (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      revision integer NOT NULL,
      day date NOT NULL,
      why text NOT NULL,
      device text,
      bytes integer NOT NULL,
      doc bytea NOT NULL,
      written_at timestamptz NOT NULL,
      saved_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, revision)
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;
    -- Sign in with Apple (the iPhone app): an account has a Google id, an Apple id, or both, joined
    -- by a verified email the two share.
    ALTER TABLE users ALTER COLUMN google_id DROP NOT NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_id text UNIQUE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_uses integer NOT NULL DEFAULT 0;
    -- Emails an admin gave unlimited free filings (admin.ts), lowercased, kept before they sign up.
    CREATE TABLE IF NOT EXISTS ai_members (
      email text PRIMARY KEY,
      added_by text,
      added_at timestamptz NOT NULL DEFAULT now()
    );
    -- One-time codes that sign a phone in to an account a computer is already signed in to.
    -- Only a hash of the code is kept; a code lives ten minutes and is spent on first use.
    CREATE TABLE IF NOT EXISTS link_codes (
      code_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      used_at timestamptz
    );
    -- What a signed-in person sent as feedback, by the ticket it became, so their history can show
    -- it (feedback.ts). Where it stands is the board's to say; this goes with the account.
    CREATE TABLE IF NOT EXISTS feedback (
      key text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text text NOT NULL,
      platform text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS feedback_user ON feedback (user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS feed_tokens (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    -- Ledgers shared by a link (share.ts), one link each: what its guests may do, and how many tasks were added by it today.
    CREATE TABLE IF NOT EXISTS shares (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ledger_id text NOT NULL,
      token text NOT NULL UNIQUE,
      can_edit boolean NOT NULL DEFAULT true,
      notes boolean NOT NULL DEFAULT false,
      added integer NOT NULL DEFAULT 0,
      added_on date NOT NULL DEFAULT CURRENT_DATE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, ledger_id)
    );
    -- AI keys, encrypted on the user's computers with a key made from their sync passphrase.
    -- Nothing here can be read without it: the salt and scrypt settings let each computer make
    -- the same key, the check is a known phrase sealed with it so a wrong passphrase is caught.
    CREATE TABLE IF NOT EXISTS key_vaults (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      salt text NOT NULL,
      kdf jsonb NOT NULL,
      check_blob text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    -- One row per distinct key. The id is an HMAC of the key under the passphrase's key, so the
    -- same key from two computers lands on one row and the server cannot tell what it is. A row
    -- is live while added_at is later than deleted_at; both only ever move forward.
    -- The vault's own keys, so a device that signs in gets them without a passphrase. Sealed with a
    -- key the server makes from its own secret: the database alone does not open them, the running
    -- server does. Made by the first device that has the keys; gone with the vault.
    CREATE TABLE IF NOT EXISTS vault_escrow (
      user_id uuid PRIMARY KEY REFERENCES key_vaults(user_id) ON DELETE CASCADE,
      blob text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS vault_items (
      user_id uuid NOT NULL REFERENCES key_vaults(user_id) ON DELETE CASCADE,
      id text NOT NULL,
      blob text NOT NULL,
      added_at bigint NOT NULL,
      deleted_at bigint,
      PRIMARY KEY (user_id, id)
    );
    -- What each computer last read of its AI plans, for the phone (ais.ts).
    CREATE TABLE IF NOT EXISTS ai_reports (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device text NOT NULL,
      name text NOT NULL,
      report jsonb NOT NULL,
      at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, device)
    );
    -- The connector (connector/oauth.ts): an OAuth 2.1 server for AI agents. Every secret here is
    -- kept as a SHA-256 hash. A client is what an agent registered for itself; a grant is one
    -- person letting one client in, and holds the session version it was made under, so a sign out
    -- everywhere ends it; its tokens and codes go with the account.
    CREATE TABLE IF NOT EXISTS oauth_clients (
      id text PRIMARY KEY,
      secret_hash text,
      name text NOT NULL,
      redirect_uris jsonb NOT NULL,
      auth_method text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS oauth_grants (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id text NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
      scope text NOT NULL,
      token_version integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      used_at timestamptz,
      revoked_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS oauth_codes (
      hash text PRIMARY KEY,
      client_id text NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      redirect_uri text NOT NULL,
      challenge text NOT NULL,
      scope text NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz,
      grant_id uuid
    );
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      hash text PRIMARY KEY,
      grant_id uuid NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
      kind text NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens (grant_id);
    -- Who is signed in (sessions.ts). A row that says a session ended ends it; a missing one says nothing.
    CREATE TABLE IF NOT EXISTS sessions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name text,
      system text,
      created_at timestamptz NOT NULL DEFAULT now(),
      seen_at timestamptz NOT NULL DEFAULT now(),
      ended_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
    -- One row, written to see that the database takes a write (health.ts).
    CREATE TABLE IF NOT EXISTS heartbeat (
      id integer PRIMARY KEY,
      beats bigint NOT NULL,
      at timestamptz NOT NULL
    );
    -- Crashes somebody said yes to sending (crash.ts): where in the code, never whose or about what.
    CREATE TABLE IF NOT EXISTS crashes (
      id text PRIMARY KEY,
      version text NOT NULL,
      commit_id text,
      platforms text[] NOT NULL,
      name text NOT NULL,
      stack text NOT NULL,
      count integer NOT NULL DEFAULT 1,
      first_seen timestamptz NOT NULL DEFAULT now(),
      last_seen timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS crashes_seen ON crashes (last_seen DESC);
    -- Browsers that are told what rings with no Mayorly open in them (push.ts): where, sealed with which keys, and
    -- the settings that device keeps to itself.
    CREATE TABLE IF NOT EXISTS push_subs (
      endpoint text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session uuid,
      device text NOT NULL,
      keys jsonb NOT NULL,
      phone jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      seen_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);
    -- The address that adds a task (door.ts): one an account, and all it can do.
    CREATE TABLE IF NOT EXISTS door_tokens (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    -- iPhones that are told when something they would ring or show has changed (pocket.ts): Apple's token for the phone
    -- and the one for its lock screen, the settings it keeps to itself, and when it last had an answer or a word.
    CREATE TABLE IF NOT EXISTS pockets (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device text NOT NULL,
      token text NOT NULL,
      built boolean NOT NULL,
      live text,
      writer text,
      phone jsonb NOT NULL,
      session uuid,
      token_version integer NOT NULL,
      heard timestamptz NOT NULL DEFAULT now(),
      seen_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, device)
    );
    CREATE INDEX IF NOT EXISTS pockets_token ON pockets (token);
    -- The bytes of the pictures and files on people's tasks (files.ts), under their sha256; what they are called is in the
    -- document alone. unnamed_since: from when no task has named it.
    CREATE TABLE IF NOT EXISTS files (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id text NOT NULL,
      bytes integer NOT NULL,
      data bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      unnamed_since timestamptz,
      PRIMARY KEY (user_id, id)
    );
`

export interface Step { id: number; what: string; sql: string }

export const STEPS: readonly Step[] = [
  { id: 1, what: 'the tables as they were before there were steps', sql: SCHEMA },
  {
    id: 2,
    what: 'the calendar address by its hash',
    sql: `
    -- Looked up by its hash, and sealed for whoever is signed in to see it again (addresses.ts). What was kept as it is
    -- gets both as the server starts, and goes a day later: until then the server before this one still finds it.
    ALTER TABLE feed_tokens ALTER COLUMN token DROP NOT NULL;
    ALTER TABLE feed_tokens ADD COLUMN IF NOT EXISTS hash text UNIQUE;
    ALTER TABLE feed_tokens ADD COLUMN IF NOT EXISTS sealed text;
    ALTER TABLE feed_tokens ADD COLUMN IF NOT EXISTS sealed_at timestamptz;`,
  },
  {
    id: 3,
    what: 'tokens for the API and the addresses that hear of changes',
    sql: `
    -- The person's own tokens for the API (api.ts), by their hash: seen once, as they are made. A token may name one
    -- address that hears what changes on the list (hooks.ts), its secret sealed, since the server signs with it.
    CREATE TABLE IF NOT EXISTS api_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name text NOT NULL,
      hash text NOT NULL UNIQUE,
      can_change boolean NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      used_at timestamptz,
      hook_url text,
      hook_secret text,
      hook_heard_at timestamptz,
      hook_failing_since timestamptz,
      hook_error text,
      hook_next_at timestamptz,
      hook_ended_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens (user_id);
    -- What such an address has still to hear, in the order it happened, written with the change itself.
    CREATE TABLE IF NOT EXISTS hook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      n bigserial,
      token_id uuid NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
      body text NOT NULL,
      tries integer NOT NULL DEFAULT 0,
      made_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS hook_events_token ON hook_events (token_id, n);`,
  },
  {
    id: 4,
    what: 'when somebody last asked for an assistant to be let in',
    sql: `
    -- A client an assistant registered and nobody used for ninety days is taken away (connector/oauth.ts).
    ALTER TABLE oauth_clients ADD COLUMN IF NOT EXISTS seen_at timestamptz;`,
  },
  {
    id: 5,
    what: 'public client ids for importing tasks',
    sql: 'CREATE TABLE IF NOT EXISTS movein_clients (app text PRIMARY KEY, client_id text NOT NULL);',
  },
  {
    id: 6,
    what: 'who pays for Premium, and what the AI of a month cost',
    sql: `
    -- Which subscription of Stripe's an account has, and how it stood when it was last asked about (premium.ts).
    CREATE TABLE IF NOT EXISTS premium (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      customer text NOT NULL,
      subscription text NOT NULL,
      status text NOT NULL,
      until timestamptz,
      ends boolean NOT NULL DEFAULT false,
      seen_at timestamptz NOT NULL DEFAULT now()
    );
    -- How often Mayorly's own AI answered for an account in a month, and what that cost in millionths of a dollar.
    -- Never what was asked.
    CREATE TABLE IF NOT EXISTS ai_months (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month text NOT NULL,
      uses integer NOT NULL DEFAULT 0,
      micro bigint NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, month)
    );`,
  },
  {
    id: 7,
    what: 'answers to small device presses',
    sql: `CREATE TABLE IF NOT EXISTS small_presses (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id uuid NOT NULL,
      answer jsonb NOT NULL,
      at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, id)
    );`,
  },
  {
    id: 8,
    what: 'daily totals of what Mayorly\'s own AI cost',
    sql: `
    -- Daily totals of Mayorly's own AI (costs.ts), by UTC day, model and what for. No person in it.
    CREATE TABLE IF NOT EXISTS house_days (
      day date NOT NULL,
      model text NOT NULL,
      kind text NOT NULL,
      uses integer NOT NULL DEFAULT 0,
      input bigint NOT NULL DEFAULT 0,
      output bigint NOT NULL DEFAULT 0,
      searches integer NOT NULL DEFAULT 0,
      micro bigint NOT NULL DEFAULT 0,
      PRIMARY KEY (day, model, kind)
    );
    -- Carry over what ai_months has so far, summed over everybody, on the first of each month.
    INSERT INTO house_days (day, model, kind, uses, input, output, searches, micro)
    SELECT to_date(month || '-01', 'YYYY-MM-DD'), '', 'before', sum(uses)::integer, 0, 0, 0, sum(micro)::bigint
      FROM ai_months
      WHERE month ~ '^[0-9]{4}-[0-9]{2}$'
      GROUP BY month
    ON CONFLICT (day, model, kind) DO NOTHING;`,
  },
  {
    id: 9,
    what: 'the ticket answering each feedback id',
    sql: `CREATE TABLE IF NOT EXISTS feedback_ids (
      id text PRIMARY KEY,
      key text NOT NULL,
      at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS feedback_ids_at ON feedback_ids (at);`,
  },
  {
    id: 10,
    what: 'who tries Premium: a hundred seats, each with the most it may cost',
    sql: `CREATE TABLE ai_trials (
      seat smallint PRIMARY KEY CHECK (seat BETWEEN 1 AND 100),
      user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      began timestamptz NOT NULL DEFAULT now(),
      micro bigint NOT NULL DEFAULT 0 CHECK (micro BETWEEN 0 AND 250000),
      uses integer NOT NULL DEFAULT 0
    );`,
  },
]

/** One number for all servers of this database: whoever has the lock runs the steps, and any other waits for it. */
const LOCK = 7_302_114

/** What a step may wait for a table that a server still at work holds, before it gives way and is tried again. */
const LOCK_WAIT = '10s'

/**
 * Runs the steps this database has not had, each in a transaction of its own under the lock, and gives their numbers.
 * One that fails leaves nothing of itself behind, and those before it stay. A database that is further than this server
 * knows is an older server's, put back: it runs on what there is.
 */
export async function applySteps(db: Db, steps: readonly Step[] = STEPS): Promise<number[]> {
  const ran: number[] = []
  for (const step of steps) {
    await db.query('BEGIN')
    try {
      await db.query(`SET LOCAL lock_timeout = '${LOCK_WAIT}'`)
      await db.query("SET LOCAL statement_timeout = '10min'")
      await db.query(`SELECT pg_advisory_xact_lock(${LOCK})`)
      await db.query('CREATE TABLE IF NOT EXISTS schema_steps (id integer PRIMARY KEY, what text NOT NULL, at timestamptz NOT NULL DEFAULT now())')
      const { rows } = await db.query('SELECT 1 FROM schema_steps WHERE id = $1', [step.id])
      if (!rows.length) {
        await db.query(step.sql)
        await db.query('INSERT INTO schema_steps (id, what) VALUES ($1, $2)', [step.id, step.what])
        ran.push(step.id)
      }
      await db.query('COMMIT')
    } catch (err) {
      await db.query('ROLLBACK').catch(() => {})
      throw err
    }
  }
  return ran
}
