import { describe, expect, it } from 'vitest'
import { SETTINGS_FORM, type Field, type Form } from '../../../src/shared/settingsform'
import { settingsShape } from './settings.js'

// A longer request said out loud (src/shared/more.ts) names the same settings as an agent does, but no schema library is
// in the apps: this holds the table it goes by to what the tool takes.

type Any = { unwrap?: () => Any; shape?: Record<string, Any>; safeParse: (v: unknown) => { success: boolean } }
const inner = (x: Any): Any => (x.shape || !x.unwrap ? x : inner(x.unwrap()))
const isForm = (f: Field | Form): f is Form => typeof f === 'object' && !Array.isArray(f)

/** What a field takes, and what it does not. */
function samples(f: Field): { yes: unknown[]; no: unknown[] } {
  if (f === 'on') return { yes: [true, false], no: ['on', 1] }
  if (f === 'week') return { yes: [{ monday: ['09:00-12:00', '13:00-17:00'], sunday: [] }], no: [{ someday: [] }, { monday: 'all day' }] }
  if (f === 'names') return { yes: [['WRK']], no: ['WRK'] }
  if (f === 'key') return { yes: ['Alt+N', ''], no: ['N', 'hello'] }
  if (f === 'text') return { yes: ['America/Chicago'], no: [7] }
  const [lo, hi] = f as readonly [number, number]
  if (typeof lo === 'number') return { yes: [lo, hi], no: [lo - (hi > 2 ? 1 : 0.05), hi + (hi > 2 ? 1 : 0.05), 'five'] }
  return { yes: [...(f as readonly string[])], no: ['nothing of the kind', true] }
}

function hold(form: Form, shape: Record<string, Any>, at: string) {
  expect(Object.keys(form).sort(), at).toEqual(Object.keys(shape).sort())
  for (const [name, f] of Object.entries(form)) {
    const where = `${at}.${name}`
    if (isForm(f)) hold(f, inner(shape[name]).shape!, where)
    else {
      const { yes, no } = samples(f)
      for (const v of yes) expect(shape[name].safeParse(v).success, `${where} takes ${JSON.stringify(v)}`).toBe(true)
      for (const v of no) expect(shape[name].safeParse(v).success, `${where} refuses ${JSON.stringify(v)}`).toBe(false)
    }
  }
}

describe('the settings as voice names them', () => {
  it('are the settings the tool takes, by the same names and limits', () => {
    const { apply_computer_to: _where, keymap: _keys, hidden_market_ideas: _ideas, flow_views: _views, ...groups } = settingsShape
    hold(SETTINGS_FORM, Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, inner(v as unknown as Any)])) as never, 'settings')
  })
})
