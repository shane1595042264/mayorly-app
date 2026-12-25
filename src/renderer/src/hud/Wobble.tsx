import type { CSSProperties } from 'react'

// Dancing letters, as Balatro sets its words: each letter bobs and tilts on its own beat, a little
// behind the one before, so a line of text ripples. Words stay whole, so a line breaks between them;
// a no-break space (a time and its AM) joins its two words into one. Text only, never a sprite.
// `still` keeps the letters at rest (reduced motion).

/** Space a line may break at: any but the no-break ones. */
const BREAK = /([^\S\u00a0\u202f\u2007]+)/
const GAP = /^[^\S\u00a0\u202f\u2007]*$/

export function Wobble({ text, className, still = false }: { text: string; className?: string; still?: boolean }) {
  let i = 0
  return (
    <span className={`wobble ${still ? 'is-still' : ''} ${className ?? ''}`} aria-label={text}>
      {text.split(BREAK).map((word, w) =>
        GAP.test(word) ? (
          ' '
        ) : (
          <span className="wobble-word" key={w} aria-hidden>
            {[...word].map((ch) => (
              <span className="wobble-ch" key={i} data-ch={ch} style={{ '--i': i++ } as CSSProperties}>
                {ch}
              </span>
            ))}
          </span>
        ),
      )}
    </span>
  )
}
