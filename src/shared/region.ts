// Which country a computer is set to, as far as anything of Mayorly's goes by it: the only holidays it knows are those of
// the US, so they are off by themselves only there. Pure.

/** The US and what is part of it, where its federal holidays are kept. */
const US = ['US', 'PR', 'VI', 'GU', 'AS', 'MP', 'UM']

/** Whether US federal holidays are days off here. A system that does not say where it is counts as there, as it did before anybody asked. */
export const usHolidaysHere = (region: string | null | undefined): boolean => !region || US.includes(region.toUpperCase())

/** The region of a language tag, for a page that has nobody else to ask: "de-CH" is CH, and a bare "en" says nothing. */
export function regionOf(tag: string): string | null {
  try {
    return new Intl.Locale(tag).region ?? null
  } catch {
    return null
  }
}
