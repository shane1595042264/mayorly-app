import { choreNamed, choresOf, choreTitle, placeInShelf, sectionOf, type Entry, type Id, type MayorlyState } from '@core/index'
import { everOn } from '@core/logindex'
import { fileTo } from '../lib/filing'
import { dispatch } from '../store'

const COUCH = '@couch'
const CHORES = '@chores'
/** Out of its section, in the ledger it is in. */
const TOP = '@top'

/**
 * The ledgers of such a menu, each with its sections under it, a little further in. A menu shows the code of the ledger
 * alone, as it does where there are none. `here`: the tasks it is about, in one ledger: they can be taken out of a section.
 */
export function LedgerOptions({ s, here }: { s: MayorlyState; here: Entry[] }) {
  return s.ledgers.flatMap((l) => {
    const mine = here.filter((e) => e.ledgerId === l.id)
    const at = mine.length > 0 && mine.length === here.length ? sectionOf(s, mine[0])?.id : undefined
    return [
      <option key={l.id} value={l.id}>{l.code}</option>,
      ...(l.sections ?? []).map((x) => <option key={x.id} value={x.id}>{`\u00a0\u00a0\u00a0${x.name}${at === x.id && mine.every((e) => e.sectionId === at) ? ' (here)' : ''}`}</option>),
      ...(mine.some((e) => sectionOf(s, e)) ? [<option key={TOP} value={TOP}>{'\u00a0\u00a0\u00a0No section'}</option>] : []),
    ]
  })
}
/** Which section was picked in it, or the top of the ledger they are in; null for everything else there. */
export function placeOfOption(s: MayorlyState, value: string, ledgerId: Id | null): { ledgerId: Id | null; sectionId: Id | null } | null {
  if (value === TOP) return { ledgerId, sectionId: null }
  const l = s.ledgers.find((x) => x.sections?.some((y) => y.id === value))
  return l ? { ledgerId: l.id, sectionId: value } : null
}

/** A row's ledger: the tray, each ledger by its code, the chores, which make it a chore while nobody has worked on it, and the couch, which makes it a couch item. */
export function LedgerSelect({ e, s }: { e: Entry; s: MayorlyState }) {
  return (
    <select
      className="code-select mono"
      value={e.ledgerId ?? ''}
      title={sectionOf(s, e) ? placeInShelf(s, e) : undefined}
      onChange={(ev) => {
        const v = ev.target.value
        const under = placeOfOption(s, v, e.ledgerId)
        if (under) return fileTo(s, [e.id], under.ledgerId, under.sectionId)
        if (v === COUCH) {
          // On the desk, the block goes to the couch on the same clock, as the clerk's move does.
          const onDesk = s.desk.block?.entryId === e.id && s.desk.status !== 'idle'
          dispatch({ type: 'entry/toLeisure', id: e.id, start: onDesk, log: `couch '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}': moved by hand` })
        } else if (v === CHORES) dispatch({ type: 'entry/toChore', id: e.id })
        else dispatch({ type: 'entry/update', id: e.id, patch: { ledgerId: v || null } })
      }}
      aria-label="Ledger"
    >
      <option value="">TRAY</option>
      <LedgerOptions s={s} here={[e]} />
      {/* Its time on the desk belongs to a task, and no two chores have one name. */}
      <option value={CHORES} disabled={s.desk.block?.entryId === e.id || everOn(s, e.id) || !!choreNamed(choresOf(s), choreTitle(e.title))}>CHORES</option>
      <option value={COUCH}>COUCH</option>
    </select>
  )
}
