import { choreNamed, choresOf, choreTitle, type Entry, type MayorlyState } from '@core/index'
import { everOn } from '@core/logindex'
import { dispatch } from '../store'

const COUCH = '@couch'
const CHORES = '@chores'

/** A row's ledger: the tray, each ledger by its code, the chores, which make it a chore while nobody has worked on it, and the couch, which makes it a couch item. */
export function LedgerSelect({ e, s }: { e: Entry; s: MayorlyState }) {
  return (
    <select
      className="code-select mono"
      value={e.ledgerId ?? ''}
      onChange={(ev) => {
        const v = ev.target.value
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
      {s.ledgers.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
      {/* Its time on the desk belongs to a task, and no two chores have one name. */}
      <option value={CHORES} disabled={s.desk.block?.entryId === e.id || everOn(s, e.id) || !!choreNamed(choresOf(s), choreTitle(e.title))}>CHORES</option>
      <option value={COUCH}>COUCH</option>
    </select>
  )
}
