import { useEffect, type ReactNode } from 'react'
import type { SaveTrouble } from '../savefile'
import { thisDevice } from '../platform'
import { canGoBack, goBack, restartIntoUpdate, useUpdates } from '../updater'

// The whole screen when Mayorly cannot go on by itself: what happened, in plain words, and what there is to do
// about it. Nothing here moves, sounds or reads the account, since what broke may be any of that.

interface Way { label: string; go: () => void }

export function Stopped({ title, children, detail, ways }: { title: string; children: ReactNode; detail?: string; ways: Way[] }) {
  const u = useUpdates()
  const all: Way[] = [
    // A newer version that came down meanwhile is the likeliest to help.
    ...(u.phase === 'ready' ? [{ label: `Open the new version${u.version ? `, ${u.version}` : ''}`, go: restartIntoUpdate }] : []),
    ...ways,
    ...(canGoBack() ? [{ label: 'Go back to the last version', go: () => void goBack() }] : []),
  ]
  return (
    <main className="stopped" role="alert">
      <h1>{title}</h1>
      {children}
      <div className="stopped-ways">
        {all.map((w, i) => <button type="button" key={w.label} className={`btn ${i === 0 ? 'white' : ''}`} onClick={w.go}>{w.label}</button>)}
      </div>
      {detail && <p className="stopped-detail">{detail}</p>}
    </main>
  )
}

const reload = () => location.reload()

/** The screen broke as it was drawn. */
export function Broke({ error }: { error: unknown }) {
  return (
    <Stopped title="Mayorly stopped drawing" detail={error instanceof Error ? error.message : String(error)} ways={[{ label: 'Reload', go: reload }]}>
      <p>Something on the screen broke. Your tasks are in {thisDevice} as you left them.</p>
    </Stopped>
  )
}

/** It never got as far as a screen. */
export function NoStart({ error }: { error: unknown }) {
  return (
    <Stopped title="Mayorly did not start" detail={error instanceof Error ? error.message : String(error)} ways={[{ label: 'Try again', go: reload }]}>
      <p>Your tasks are still in {thisDevice}.</p>
    </Stopped>
  )
}

/** Another tab has Mayorly now (web.ts): one at a time writes the save. */
export function Elsewhere({ here }: { here: () => void }) {
  return (
    <Stopped title="Mayorly is open in another tab" ways={[{ label: 'Use it here', go: here }]}>
      <p>One tab at a time has your desk. Nothing is lost: it goes on where that one is.</p>
    </Stopped>
  )
}

/** There is a save that does not open (savefile.ts). Nothing is written until somebody goes on. */
export function SaveStopped({ trouble, goOn }: { trouble: SaveTrouble; goOn: () => void }) {
  const { kind, account } = trouble
  useEffect(() => {
    // Started behind the lock, where iOS holds the files back: as it is looked at, they may well open.
    if (kind !== 'closed' || document.visibilityState === 'visible') return
    const look = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [kind])
  const again = { label: 'Try again', go: reload }
  if (kind === 'closed') return (
    <Stopped title="Your save did not open" detail={trouble.message} ways={[again, { label: 'Go on with the last copy', go: goOn }]}>
      <p>It is on this iPhone, but iOS did not hand it over just now. Nothing was changed. It mostly opens at the next try, or after the iPhone has been restarted.</p>
      <p>The last copy is from today or the day you last used Mayorly. The save stays here under another name.</p>
    </Stopped>
  )
  if (kind === 'stuck') return (
    <Stopped title="Your save is damaged" detail={trouble.message} ways={[again]}>
      <p>It could not be read, and not be put aside either, so Mayorly leaves it alone. Make some room on this iPhone, or restart it, and try again.</p>
    </Stopped>
  )
  return (
    <Stopped title="Your save is damaged" detail={trouble.message} ways={[again, { label: 'Go on without it', go: goOn }]}>
      <p>It could not be read, and there is no copy of it here that can. Nothing was changed.</p>
      <p>{account ? 'You are signed in: go on, and your tasks come back from your account.' : 'You are not signed in, so you would go on with an empty list. An account you used here before still has its tasks: sign in again under Settings.'} The damaged save stays on this iPhone under another name.</p>
    </Stopped>
  )
}
