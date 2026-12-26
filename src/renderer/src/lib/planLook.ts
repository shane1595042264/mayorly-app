import { Asterisk, OpenAiLogo, Parachute, StarFour, type Icon } from '@phosphor-icons/react'
import type { UsageId } from '../../../shared/usage'

/** One mark and one colour a plan, the same on the AI tab and under the tomato, and never the colour without the mark or the name. */
export const PLAN_LOOK: Record<UsageId | 'skydive', { icon: Icon; color: string }> = {
  claude: { icon: Asterisk, color: '#d9744f' },
  chatgpt: { icon: OpenAiLogo, color: '#2f9e7c' },
  skydive: { icon: Parachute, color: '#4b9be6' },
  gemini: { icon: StarFour, color: '#cf6bb0' },
}
