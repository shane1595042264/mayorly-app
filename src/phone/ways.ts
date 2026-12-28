import { sayLike } from '@core/index'
import { waysOf } from '../shared/clock'
import type { PhoneEngine } from './engine'

/**
 * How a time and a date are said on this phone, or in this browser: by its language and region, as far as the page is
 * told of them, and by Settings over that. The iPhone's own switch, 24-Hour Time, is not in what WebKit says of a
 * region, so somebody who turned that one says it here too.
 */
export function startWays(engine: PhoneEngine): void {
  const say = () => sayLike(waysOf(null, engine.state.settings.clock))
  say()
  engine.on(say)
}
