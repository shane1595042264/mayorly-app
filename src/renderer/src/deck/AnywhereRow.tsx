import { useState } from 'react'
import { ArrowSquareOut } from '@phosphor-icons/react'
import { BROWSER_AT } from '../../../shared/words'
import { openLink } from '../lib/Linked'
import { Row } from './SettingsParts'

/** Mayorly in a browser: nothing to install, for a computer that is somebody else's or a system it is not made for. */
export function AnywhereRow() {
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard.writeText(BROWSER_AT).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, () => {})
  return (
    <Row title="In any browser" desc="Mayorly opens there too, with nothing to install: on Linux, a Chromebook, Android, or a computer that is not yours. Sign in, and it is the same tasks." setting="browser, web app, linux, chromebook, android, other computer, address, link">
      <div className="form-row">
        <label className="field grow"><span className="field-label caps">Address</span><input value={BROWSER_AT} readOnly onFocus={(e) => e.currentTarget.select()} spellCheck={false} /></label>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy address'}</button>
        <button type="button" className="btn ghost" onClick={() => openLink(BROWSER_AT)}><ArrowSquareOut size={16} aria-hidden /> Open it</button>
      </div>
    </Row>
  )
}
