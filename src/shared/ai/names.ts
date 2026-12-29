// What a model is called, and who reads the lines somebody writes: said on every screen that asks an AI. Pure, and small,
// since the phone's first page needs it and nothing else of all that asks (ask.ts).

/** A model's id as its maker writes the name: claude-sonnet-5-6 is Claude Sonnet 5.6. */
export function modelName(id: string): string {
  const [maker, ...rest] = id.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2}|latest)$/, '').split('-')
  const words: string[] = []
  for (const w of rest) {
    if (/^\d+$/.test(w) && /^\d+(?:\.\d+)?$/.test(words.at(-1) ?? '')) words.push(`${words.pop()}.${w}`)
    else words.push(/^\d/.test(w) ? w : w[0]?.toUpperCase() + w.slice(1))
  }
  const name = { gpt: 'GPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok' }[maker] ?? maker
  return maker === 'gpt' ? `${name}-${words.join(' ')}` : [name, ...words].join(' ')
}

/** Who reads the lines you write, in a few words: "Claude Haiku, your Claude plan". */
export const readerWords = (r: { model: string; by: string }): string => (r.model ? `${modelName(r.model)}, ${r.by}` : r.by)
