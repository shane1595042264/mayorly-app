import { Asterisk, Key, OpenAiLogo, Parachute, StarFour, type Icon } from '@phosphor-icons/react'
import type { UsageId } from '../../../shared/usage'

/** One mark and one colour a plan, the same on the AI tab and under the tomato, and never the colour without the mark or the name. */
export const PLAN_LOOK: Record<UsageId | 'skydive', { icon: Icon; color: string }> = {
  claude: { icon: Asterisk, color: '#d9744f' },
  chatgpt: { icon: OpenAiLogo, color: '#2f9e7c' },
  skydive: { icon: Parachute, color: '#4b9be6' },
  gemini: { icon: StarFour, color: '#cf6bb0' },
}

/** Mayorly's own API key: a neutral slate separate from the four plans and the amber accent; words stay in ink. */
export const HOUSE_LOOK: { icon: Icon; color: string } = { icon: Key, color: '#9aa6ae' }
