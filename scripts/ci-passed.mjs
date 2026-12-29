// Waits until ci.yml has passed on the commit a release is made of, and fails when it has not: a release reaches every
// computer within the hour, so it does not go out while a check on the same commit is red. checks.yml runs it, beside the
// builds of a release, which take longer than the checks do, so it costs a release no time, and before the web goes live.
//
//   node scripts/ci-passed.mjs <commit, all 40 letters>
//
// Reads, from the environment:
//   GITHUB_REPOSITORY  owner/name
//   GH_TOKEN           the job's own token (actions: read), or none for a look by hand
//   MAY_FAIL           names of ci.yml's jobs a release does not wait for and does not count, with spaces between: the
//                      one place for a check known to fail for reasons of its own. The rest of the gate stays shut.
//
// ci.yml is not called from either: it runs on every push anyway, and would run twice. [skip ci] in a commit message
// skips both. When a check failed for nothing, run its failed jobs again and then the failed ones here.
import { pathToFileURL } from 'node:url'

/** How long to wait for a run of ci.yml to show up at all, and for its checks to end. */
const NONE_MS = 10 * 60_000
const LIMIT_MS = 50 * 60_000
const EVERY_MS = 15_000

const GOOD = new Set(['success', 'skipped', 'neutral'])

/**
 * What the jobs of one run come to: `wait`, `pass` or `fail`, the names that decide it, and those let through. A check
 * that failed is a no at once, whatever else is still going. GitHub makes all jobs of ci.yml as its run begins, since
 * none of them waits for another, so an empty list is one it has not made yet and never a pass.
 * @param {{ name: string, status: string, conclusion: string | null }[]} jobs
 * @param {string[]} mayFail
 */
export function verdict(jobs, mayFail = []) {
  const counted = jobs.filter((j) => !mayFail.includes(j.name))
  const failed = counted.filter((j) => j.status === 'completed' && !GOOD.has(j.conclusion ?? ''))
  const going = counted.filter((j) => j.status !== 'completed')
  const through = jobs.filter((j) => mayFail.includes(j.name) && j.status === 'completed' && !GOOD.has(j.conclusion ?? ''))
  const say = failed.length ? 'fail' : going.length || !counted.length ? 'wait' : 'pass'
  return { say, names: (failed.length ? failed : going).map((j) => j.name), through: through.map((j) => j.name) }
}

/**
 * The verdict of a commit from each of its runs, newest first: one that passed is enough (the same commit pushed as a
 * branch and then as main has two), and only the newest one says no.
 */
export function together(verdicts) {
  return verdicts.find((v) => v.say === 'pass') ?? verdicts[0] ?? { say: 'none', names: [], through: [] }
}

async function main(sha) {
  const repo = process.env.GITHUB_REPOSITORY
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error(`"${sha ?? ''}" is no commit: give all 40 letters of it`)
  if (!repo) throw new Error('no GITHUB_REPOSITORY')
  const mayFail = (process.env.MAY_FAIL ?? '').split(/[\s,]+/).filter(Boolean)
  const token = process.env.GH_TOKEN
  const get = async (path) => {
    const res = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'mayorly-release', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`)
    return res.json()
  }
  // A pull request's run tests a merge with main, which is another tree than the one released.
  const look = async () => {
    const { workflow_runs: runs } = await get(`actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=20`)
    const mine = runs.filter((r) => r.event !== 'pull_request').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    const verdicts = []
    for (const r of mine) {
      const { jobs } = await get(`actions/runs/${r.id}/jobs?per_page=100`)
      verdicts.push({ ...verdict(jobs, mayFail), url: r.html_url })
    }
    return together(verdicts)
  }

  const began = Date.now()
  let last = ''
  for (;;) {
    const waited = Date.now() - began
    let v = null
    try {
      v = await look()
    } catch (err) {
      // GitHub has moments of its own: another look, until the time is up.
      console.log(`[checks] ${err instanceof Error ? err.message : err}`)
    }
    if (v) {
      const line = `${v.say}${v.names.length ? `: ${v.names.join(', ')}` : ''}`
      if (line !== last) console.log(`[checks] after ${Math.round(waited / 1000)} s, ${line}`)
      last = line
      if (v.say === 'pass') {
        for (const name of v.through) console.log(`::warning title=${name} failed::It may (MAY_FAIL in checks.yml), so the release goes out. ${v.url}`)
        return
      }
      if (v.say === 'fail') throw new Error(`${v.names.join(', ')} failed on this commit, so nothing is released. Mend it and push, or when it failed for nothing run its failed jobs again, then the failed ones here: ${v.url}`)
      if (v.say === 'none' && waited > NONE_MS) throw new Error('ci.yml never ran on this commit. Run it by hand (gh workflow run ci.yml --ref main), then the failed jobs here again')
    }
    if (waited > LIMIT_MS) throw new Error(`still waiting after ${LIMIT_MS / 60_000} minutes${last ? ` (${last})` : ''}, so nothing is released`)
    await new Promise((done) => setTimeout(done, EVERY_MS))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((err) => {
    console.log(`::error title=No release::${err.message}`)
    process.exit(1)
  })
}
