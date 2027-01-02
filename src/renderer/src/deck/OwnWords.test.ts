import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PLAN_IDS, planUnknown, type PlanStatus } from '../../../shared/ai/plans'
import type { Bridge } from '../../../shared/bridge'
import { Plan } from './OwnWords'

// Each of the person's AIs in Settings, Voice, drawn without a page.

vi.mock('../bridge', () => ({ bridge: {} }))
vi.mock('../store', () => ({ dispatch: () => {}, useNow: () => 0, useAi: () => ({}) }))

const said = (p: Partial<PlanStatus> & Pick<PlanStatus, 'id' | 'is'>, app = false) =>
  renderToStaticMarkup(createElement(Plan, { p: { ...planUnknown(p.id), ...p }, app, b: {} as NonNullable<Bridge['answers']> })).replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim()

it('says of each AI what is missing of its own, with the button that gets it', () => {
  expect(said({ id: 'claude', is: 'missing' })).toBe('Claude: Claude Code is not on this computer. Install Claude Code Look again')
  expect(said({ id: 'chatgpt', is: 'missing' })).toMatch(/^ChatGPT: the ChatGPT app is not on this computer\. Get (?:the ChatGPT app|Codex) Look again$/)
  // Until 2 January 2027 somebody with Gemini was told here to get Claude Code.
  expect(said({ id: 'gemini', is: 'missing' })).toBe("Gemini: Google's Antigravity CLI is not on this computer. Install Google's CLI Look again")
  expect(said({ id: 'gemini', is: 'missing' }, true)).toContain('not on this computer, so it answers in its own app.')
})

it('has a sign-in to press for each that is signed out, and never a line for a terminal', () => {
  for (const id of PLAN_IDS) {
    expect(said({ id, is: 'out' })).toMatch(/: not signed in\. Sign in Look again$/)
    expect(said({ id, is: 'out' })).not.toMatch(/auth login|Terminal/)
  }
  expect(said({ id: 'gemini', is: 'out', verify: true })).toBe('Gemini: signed in, and Google wants the account verified. Verify with Google Look again')
  expect(said({ id: 'claude', is: 'ready', plan: 'max' })).toMatch(/^Claude .*: signed in, through Claude Code\.$/)
})
