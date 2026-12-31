import { cloneElement, useId, type ReactElement } from 'react'

/**
 * What a button means, said beside it as the pointer rests on it or the keys come to it. The styles alone show it
 * (`.hint` in deck.css), so nothing is kept of that and nothing is drawn again; a screen reader has it as what the button
 * is described by.
 */
export function Hint({ title, text, children }: { title: string; text: string; children: ReactElement<{ 'aria-describedby'?: string }> }) {
  const id = useId()
  return (
    <span className="hinted">
      {cloneElement(children, { 'aria-describedby': id })}
      <span className="hint" role="tooltip" id={id}><b>{title}</b>{text}</span>
    </span>
  )
}
