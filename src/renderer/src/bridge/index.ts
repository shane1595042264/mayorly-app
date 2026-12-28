import type { Bridge } from '../../../shared/bridge'
import { follower, type StateLine } from '../../../shared/patch'

// The desktop app's comes from its preload. In a browser main.tsx has put one there (web.ts), which runs the engine in the
// page, before it asked for any page that uses this: with the sample data and all it says, no window of the app carries it.
const given = window.mayorly as Bridge | (Omit<Bridge, 'getState' | 'onState'> & { states: StateLine })

export const bridge: Bridge = 'states' in given ? { ...given, ...follower(given.states) } : given
