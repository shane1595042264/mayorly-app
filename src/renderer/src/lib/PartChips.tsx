import { Bell, Broom, CalendarBlank, Clock, Couch, Flag, Notebook, Repeat, Tray, X, type Icon } from '@phosphor-icons/react'
import type { LinePart, PartKind } from '@core/index'
import type { LineRead } from './lineRead'

// The chips under a Capture box: what of the line was read, one each, and pressed one says that its words are meant as they
// are written. Those stand beside them, faint, and pressed are read again. A press leaves the cursor in the box.

const ICON: Partial<Record<PartKind, Icon>> = { when: CalendarBlank, often: Repeat, ring: Bell, length: Clock, ledger: Notebook, couch: Couch, chore: Broom, tray: Tray, level: Flag }
const stays = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() }
const cut = (x: string) => (x.length > 28 ? `${x.slice(0, 27).trimEnd()}…` : x)

export function PartChips({ line, size = 14, onPress }: { line: LineRead; size?: number; onPress?: () => void }) {
  if (!line.parts.length && !line.kept.length) return null
  const chip = (p: LinePart) => {
    const I = ICON[p.kind]
    return (
      <button key={`${p.kind}:${p.label}`} type="button" className="part-chip" {...stays} title="Keep the words as they are written" aria-label={`Read as ${p.label}. Keep the words as they are written`} onClick={() => { onPress?.(); line.off(p) }}>
        {I && <I size={size} aria-hidden />}
        <span>{cut(p.label)}</span>
        <X size={size - 3} weight="bold" className="part-x" aria-hidden />
      </button>
    )
  }
  return (
    <div className="part-chips" role="group" aria-label="Read in the line">
      {line.parts.map(chip)}
      {line.kept.map((words) => (
        <button key={`as:${words.join(' ')}`} type="button" className="part-chip is-as-is" {...stays} title="Read it again" aria-label={`${words.join(' ')}, as written. Read it again`} onClick={() => { onPress?.(); line.on(words) }}>
          <span>“{cut(words.join(' … '))}” as written</span>
        </button>
      ))}
    </div>
  )
}
