import { useEffect, useRef, useState } from 'react'
import type { Effect, VoiceBoard } from '../../../shared/bridge'
import { bridge } from '../bridge'
import { setSoundEnabled } from '../lib/sound'
import { CashIn } from './CashIn'
import { ImpactLayer } from './Impact'
import { VoiceBoardLayer } from './VoiceBoard'
import { lastImpact, withEffect } from '../../../shared/impact'

// An effects window's whole page (every Mac effect, and an impact on a screen the Windows overlay is
// not on): plays what the shell sends, and says it is done once nothing is left playing. A harvest
// and the impact of the task done arrive together and play together. Voice's board stays until it is answered.

type Playing = Exclude<Effect, { kind: 'voice' }> & { seq: number }

export function EffectsApp() {
  const [playing, setPlaying] = useState<Playing[]>([])
  const [board, setBoard] = useState<VoiceBoard | null>(null)
  /** A board is up, or still leaving. */
  const [boarded, setBoarded] = useState(false)
  /** One is up now: when the board it took the place of has left, that is not the end. */
  const up = useRef(false)
  const had = useRef(false)
  useEffect(() => {
    let seq = 0
    return bridge.onEffect((e) => {
      if (e.kind === 'cashin') setSoundEnabled(e.sound)
      if (e.kind !== 'voice') return setPlaying((list) => withEffect(list, { ...e, seq: ++seq }))
      up.current = !!e.board
      setBoard(e.board)
      if (e.board) setBoarded(true)
    })
  }, [])
  const busy = playing.length > 0 || boarded
  useEffect(() => {
    if (busy) had.current = true
    else if (had.current) {
      had.current = false
      bridge.effectDone()
    }
  }, [busy])
  const finish = (seq: number) => setPlaying((list) => list.filter((x) => x.seq !== seq))
  const boardOver = () => {
    up.current = false
    setBoard(null)
  }
  const speaks = lastImpact(playing)
  return (
    <>
      {playing.map((e) =>
        e.kind === 'impact' ? (
          <ImpactLayer key={e.seq} effect={e} words={e.words && e.seq === speaks} onDone={() => finish(e.seq)} />
        ) : (
          <CashIn key={e.seq} amount={e.amount} balance={e.balance} from={e.from} out={e.out} onDone={() => finish(e.seq)} />
        ),
      )}
      <VoiceBoardLayer board={board} over={boardOver} onGone={() => up.current || setBoarded(false)} />
    </>
  )
}
