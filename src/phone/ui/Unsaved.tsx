import { useEffect, useState } from 'react'
import { Warning } from '@phosphor-icons/react'
import { useAccount } from '../account'
import type { Unsaved as Why } from '../engine'
import { web } from '../platform'
import { currentEngine } from '../store'
import { showToast } from '../toast'
import '../unsaved.css'

/** The save does not reach the disk: said over the places' bar for as long as it is so, and once more when it is well again. A toast would be gone while it still is not. */
export function Unsaved() {
  const engine = currentEngine()
  const [why, setWhy] = useState<Why | null>(engine.unsaved)
  const { account } = useAccount()
  useEffect(() => engine.onSaved((now) => {
    setWhy(now)
    if (!now) showToast('Saved again')
  }), [engine])
  if (!why) return null
  const here = web ? 'this browser' : 'this iPhone'
  return (
    <div className="unsaved" role="alert">
      <Warning size={20} weight="fill" aria-hidden />
      <p>
        <b>Not saved: {why === 'full' ? `${here} is out of room` : `${here} does not let Mayorly write its file`}.</b>{' '}
        Mayorly tries again every few seconds. {account ? 'What has reached your account is safe.' : 'Closed before that, it forgets what you did since.'}
      </p>
    </div>
  )
}
