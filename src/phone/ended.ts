import { LocalNotifications } from '@capacitor/local-notifications'
import { askedChore, nextChore, type Action, type MayorlyState } from '@core/index'
import { END, type Alarm } from './alarms'
import type { EndAct } from './endings'
import type { PhoneEngine } from './engine'
import { native } from './platform'

// The buttons on a block's end, as iOS and a browser show them, and what a press on one does: from the lock screen as
// well, with Mayorly closed. Which of them one end has is worked out with the ends themselves (endings.ts), and its
// category names them (`end.rest.more`), so a page has only to know their words.

export const SAYS: Record<EndAct, string> = { rest: 'Start the rest', start: 'Start', more: '5 more minutes', done: 'Done with it', chore: 'Another chore' }
/** After a focus or a couch block, in the order endings.ts has them. */
const AFTER: EndAct[] = ['rest', 'more', 'done', 'chore']
const MORE_MS = 5 * 60_000

/** Every set of buttons an end can have: iOS wants to know its categories before the first notification that has one. */
export const endTypes = (): { id: string; actions: { id: EndAct; title: string }[] }[] => {
  const sets: EndAct[][] = [['start'], ...Array.from({ length: 2 ** AFTER.length - 1 }, (_, n) => AFTER.filter((_a, i) => (n + 1) & (1 << i)))]
  return sets.map((acts) => ({ id: `${END}${acts.join('.')}`, actions: acts.map((id) => ({ id, title: SAYS[id] })) }))
}

/** Whether what a notification says it is about is a block's end. */
export const isEnd = (about: { kind: string }): boolean => about.kind.startsWith(END)

/** The same notification as a browser takes it from the page: it shows two buttons at most, which are the first. */
export function noticeOf({ id, body, extra, actionTypeId }: Pick<Alarm, 'id' | 'body' | 'extra' | 'actionTypeId'>): NotificationOptions {
  const actions = !actionTypeId ? [] : isEnd({ kind: actionTypeId })
    ? actionTypeId.slice(END.length).split('.').map((action) => ({ action, title: SAYS[action as EndAct] }))
    : [{ action: 'done', title: 'Done' }, { action: 'later', title: 'In 10 minutes' }]
  return { body, tag: `mayorly-${id}`, icon: './icon-192.png', data: { extra: extra ?? null }, ...(actions.length ? { actions: actions.slice(0, 2) } : {}) } as NotificationOptions
}

type About = Pick<NonNullable<Alarm['extra']>, 'of' | 'when'>

/**
 * What a button comes to on the desk as it is by now, brought up to this moment: a notification lies there for hours, and
 * a press on one the desk has gone on from since does nothing. Null then, and for a tap beside the buttons.
 */
export function endAct(s: MayorlyState, action: string, { of, when }: About, now: number): Action | null {
  const { status, block, restTask } = s.desk
  if (action === 'rest') return status === 'ready' && block?.kind === 'rest' ? { type: 'desk/resume' } : null
  if (action === 'start') return status === 'ready' && block && block.kind !== 'rest' ? { type: 'desk/resume' } : null
  if (action === 'done') {
    const id = of?.startsWith(END) ? of.slice(END.length) : null
    if (s.entries.some((e) => e.id === id && e.doneAt === null)) return { type: 'entry/complete', id: id! }
    return s.leisure.some((x) => x.id === id && x.archivedAt === null) ? { type: 'leisure/clear', id: id! } : null
  }
  if (action === 'more') {
    // The rest is taken back and the block it followed goes on, as long as it was and five minutes: its own time alone
    // counts, so nothing is paid for twice. Only in the very rest that end led to.
    const last = s.segments.findLast((x) => x.kind !== 'rest' && x.end !== null)
    if (block?.kind !== 'rest' || !restTask?.block.durationMs || !last || Math.abs(last.end! - when) > 1000) return null
    const spentMs = restTask.block.durationMs
    return { type: 'desk/skipRest', cut: { durationMs: spentMs + MORE_MS, spentMs } }
  }
  const other = action === 'chore' ? nextChore(s, now) : null
  return other && typeof other !== 'string' ? other : null
}

/** Past every number alarms.ts gives, so a desk planned again never takes it away. */
const CHORE_ID = 1301

/** The chore that came for the one asked before, said there and then: with the phone locked nobody would see which it is. */
function sayChore(s: MayorlyState, now: number): void {
  const a = askedChore(s)
  if (!a?.chore || a.done) return
  const kind = `${END}chore` as const
  const it = { id: CHORE_ID, title: 'Another chore', body: `${a.chore.title}.`, ...(a.others.length ? { actionTypeId: kind } : {}), extra: { kind, of: null, when: now } }
  if (native) void LocalNotifications.schedule({ notifications: [it] }).catch(() => {})
  else void navigator.serviceWorker?.ready.then((reg) => reg.showNotification(it.title, noticeOf(it))).catch(() => {})
}

/** What a tap on a block's end, or one of its buttons, does. */
export function answerEnd(engine: Pick<PhoneEngine, 'state' | 'act' | 'dispatch'>, action: string, about: About): void {
  // Asleep until this press, the page still has the desk from before the block was over.
  engine.dispatch({ type: 'desk/tick' })
  const now = Date.now()
  const does = endAct(engine.state, action, about, now)
  if (!does) return
  engine.act(does)
  if (action === 'chore' && document.visibilityState !== 'visible') sayChore(engine.state, now)
}
