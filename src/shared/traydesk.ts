import { blockView, clearing, quickSwitch, shownChore, switcherRows, switchTarget, type Action, type MayorlyState } from '../core/index'

// What the tray's menu says of the desk, and what its Pause, Switch and Done come to: the very same as their shortcuts,
// so that neither does less than the other. Pure; src/main/tray.ts makes a menu of it.

/** A menu is as wide as its longest line. */
const LONG = 44
const short = (t: string) => ([...t].length > LONG ? `${[...t].slice(0, LONG - 1).join('').trimEnd()}…` : t)

export interface TrayDesk {
  /** What is on the desk and until when, in a line. A menu stands as it was made, so it says no clock that would run. */
  status: string
  pause: { label: string; on: boolean }
  /** `go`: what a tap of the switch shortcut does now. */
  switch: { label: string; go: Action | null }
  /** `go`: what the clear shortcut does now. */
  done: { label: string; go: Action | null }
  /** The chore just done still shows for a moment, with nothing to clear: look again once it is gone. */
  soon: boolean
}

/** Where a tap of the switch shortcut goes, by name. */
function switchName(s: MayorlyState): string | null {
  const { rows, start } = switcherRows(s)
  const row = rows[start]
  return row ? (row.kind === 'entry' ? row.entry.title : row.item.title) : switchTarget(s)
}

function statusOf(s: MayorlyState, now: number, time: (at: number) => string): string {
  const v = blockView(s, now)
  if (!v) return 'Nothing on the desk'
  const item = v.block.kind === 'leisure' ? s.leisure.find((l) => l.id === v.block.leisureId)?.title : null
  const what = short(v.block.kind === 'rest' ? 'Rest' : v.entry?.title ?? item ?? v.ledger?.name ?? v.block.label)
  if (v.status === 'paused') return `Paused: ${what}`
  if (v.status === 'ready') return `Waiting: ${what}`
  return v.remainingMs ? `${what}, until ${time(now + v.remainingMs)}` : what
}

export function trayDesk(s: MayorlyState, now: number, time: (at: number) => string): TrayDesk {
  const c = clearing(s, now)
  const asked = shownChore(s, now)
  const go = quickSwitch(s)
  const to = go && switchName(s)
  return {
    status: statusOf(s, now, time),
    pause: { label: s.desk.status === 'ready' ? 'Start' : s.desk.status === 'paused' ? 'Resume' : 'Pause', on: s.desk.status !== 'idle' },
    switch: { label: to ? `Switch to ${short(to)}` : 'Switch', go },
    done: { label: c ? `${c.what === 'chore' ? 'Chore done' : 'Done with'}${c.what === 'chore' ? ':' : ''} ${short(c.title)}` : asked && !asked.chore ? 'Done: pick a chore first' : 'Done', go: c?.action ?? null },
    soon: !!asked?.done,
  }
}
