import { useMayorly } from '../store'
import { Sheet } from './parts'

export default function Keys({ onClose }: { onClose: () => void }) {
  const { digits } = useMayorly().settings.tips
  const groups = [
    ['Places', [
      ['Q / E', 'Previous or next place'],
      ...(digits === 'tabs' ? [['1 to 4', 'Desk, Ledgers, Calendar, Couch']] : []),
      ['H / L or ← / →', 'Left or right page. In Calendar, previous or next day'],
      [',', 'Settings'], ['?', 'These keys'],
    ]],
    ['Tasks', [
      ['N', 'A new task'], ['/', 'Find or start one. In Settings, search'],
      ['Space', 'Start, pause or go on'], ['C', 'Clear'], ['Z', 'Tomorrow or back to today'],
      ['X', 'Delete'], ['U', 'Undo or press the button on the message'],
    ]],
    ['Rows', [
      ['J / K or ↓ / ↑', 'Next or previous row'], ['G / Shift G', 'First or last row'],
      ['Hold J, type 4', 'Go down four. Hold K to go up'],
      ...(digits === 'rows' ? [['4 then J', 'Go down four']] : []),
      ['↓ / ↑', 'From search to the first row and back'],
      ['Enter', 'Open the row or type in its box'], ['Space', 'Tick it, or press the button in focus'],
    ]],
    ['Letters', [
      ['F', 'Show keys for everything in sight. Type the letters to go there'],
      ['On a sheet', 'Type the letters beside a field or button. Press again for the next choice'],
      ['Enter', 'On a sheet, its main button'],
      ['Esc', 'Hide the letters, leave a box or close the sheet'],
    ]],
  ] as const
  return (
    <Sheet title="Keys" short onClose={onClose}>
      {groups.map(([title, lines]) => (
        <section key={title}>
          <h3 className="section-title">{title}</h3>
          <div className="list">
            {lines.map(([key, what]) => <div className="row" key={key}><b>{key}</b><span className="row-main">{what}</span></div>)}
          </div>
        </section>
      ))}
    </Sheet>
  )
}
