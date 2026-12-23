/** Half of an emoji, and the character 0. */
const UNKEPT = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]|\0/g

/**
 * A document as the database takes it. Postgres refuses JSON with half of an emoji or the character 0 in it, and a
 * device whose copy held one (a title cut in the middle, a calendar's text) would have every push refused from then on.
 */
export function stored(doc: unknown): string {
  const json = JSON.stringify(doc)
  // JSON writes both as escapes, and a whole emoji as itself.
  return /\\u(?:0000|d[89a-f])/.test(json) ? JSON.stringify(doc, (_k, v) => (typeof v === 'string' ? v.replace(UNKEPT, '') : v)) : json
}
