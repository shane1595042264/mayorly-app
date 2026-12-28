import type * as Reducer from './reducer'

// reduce() shares what is over between one state and the next (`draft` in reducer.ts), so a write on the state that came
// in would change a state somebody still has: the page's, a save on its way out, what a sync goes by. A test that
// imports frozen.setup.ts before the core has every state it hands to reduce() frozen, and such a write throws.

/** Frozen through and through. What was frozen before is known to be, so a state that shares with the last one costs little. */
export function frozen<T>(x: T): T {
  if (typeof x !== 'object' || x === null || Object.isFrozen(x)) return x
  for (const v of Object.values(x)) frozen(v)
  return Object.freeze(x)
}

/** The reducer, with every state that goes in frozen. No vitest here: the server's tests have one of their own. */
export function freezing(mod: typeof Reducer): typeof Reducer {
  return { ...mod, reduce: (state, ...rest) => mod.reduce(frozen(state), ...rest) }
}
