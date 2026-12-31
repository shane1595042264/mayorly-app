import { useEffect, useState } from 'react'
import type { CaptionStyle } from '../../../shared/bridge'
import { bridge } from '../bridge'

// The caption window's whole page (macOS): one line beside the pet, fed over IPC.
// The window is click-through, so the box hugs the tomato's side and the rest is air.

export function CaptionApp() {
  const [c, setC] = useState<{ text: string; side: 'left' | 'right'; style?: CaptionStyle }>({ text: '', side: 'right' })
  useEffect(() => bridge.onCaption(setC), [])
  if (!c.text) return null
  return (
    <div className={`caption-page side-${c.side}`}>
      {/* The seconds of an eye break are for the eye: nobody is read twenty numbers. */}
      <p className={`pet-sign is-caption caption-float ${c.style && c.style !== 'bar' ? `is-${c.style === 'must' ? 'notice' : c.style}` : ''}`} role={c.style === 'away' ? undefined : 'status'}>{c.text}</p>
    </div>
  )
}
