import { useRef } from 'react'
import { motion } from 'motion/react'
import { onDeskId, type FoundTask, type MayorlyState } from '@core/index'
import { useDialog } from '../lib/a11y'
import { hotkeyLabel } from '../lib/keys'
import { titleShown } from '../../../shared/links'

// Alt+Tab for tasks. The shell's key opens it and steps it; letting go of the modifier takes
// the one highlighted. App owns the keys and the choice, since a quick tap can be over before
// this has mounted. The appear is held back a beat so a tap never flashes it. The list has the
// focus and names the row it is at, so a screen reader says each one as the key steps along.

interface Props {
  s: MayorlyState
  rows: FoundTask[]
  at: number
  /** The row under the pointer, with where the pointer is: it only steers once it has moved. */
  point: (i: number, x: number, y: number) => void
  pick: (i: number) => void
}

export function Switcher({ s, rows, at, point, pick }: Props) {
  const here = onDeskId(s)
  const hotkey = hotkeyLabel(s.settings.hotkeys.switch).split('+')
  const key = hotkey.pop() ?? 'Q'
  const list = useRef<HTMLUListElement>(null)
  useDialog(list, { modal: false })
  return (
    <motion.div
      className="switcher"
      role="dialog"
      aria-label="Switch tasks"
      initial={{ opacity: 0, scale: 0.88 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.12, type: 'spring', stiffness: 560, damping: 20 }}
    >
      <ul ref={list} className="find-list" role="listbox" aria-label="Recent tasks" tabIndex={-1} aria-activedescendant={rows[at] ? `switch-to-${at}` : undefined}>
        {rows.map((row, i) => {
          const id = row.kind === 'entry' ? row.entry.id : row.item.id
          const code = row.kind === 'leisure' ? 'COUCH' : (s.ledgers.find((l) => l.id === row.entry.ledgerId)?.code ?? 'TRAY')
          return (
            <li key={id} id={`switch-to-${i}`} role="option" aria-selected={i === at} className={`find-row ${i === at ? 'is-on' : ''}`} onPointerMove={(e) => point(i, e.clientX, e.clientY)} onClick={() => pick(i)}>
              <span className="find-code">{code}</span>
              <span className="find-title">{titleShown(row.kind === 'entry' ? row.entry.title : row.item.title)}</span>
              <span className="find-meta">{id === here ? 'On the desk' : ''}</span>
            </li>
          )
        })}
      </ul>
      <footer className="hint-row">
        <span><i className="key">{key}</i> Next</span>
        <span>Let go of <i className="key">{hotkey.join('+') || 'the key'}</i> to switch</span>
        <span><i className="key">Esc</i> Cancel</span>
      </footer>
    </motion.div>
  )
}
