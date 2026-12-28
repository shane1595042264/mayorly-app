import { useRef } from 'react'
import { motion, type HTMLMotionProps } from 'motion/react'
import { useDialog } from '../lib/a11y'

/**
 * What Capture, Find and Do anything stand in, over everything: what had the cursor has it back as it closes, and Tab
 * goes round in it. `hold`: Tab is pressed for something else just now. `close`: what Esc does with the cursor on none of
 * its boxes to type in, which have an Esc of their own.
 */
export function Box({ label, hold, close, children, ...rest }: { label: string; hold?: boolean; close?: () => void } & HTMLMotionProps<'div'>) {
  const box = useRef<HTMLDivElement>(null)
  useDialog(box, { hold })
  const out = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) close?.()
  }
  return <motion.div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={out} {...rest}>{children}</motion.div>
}
