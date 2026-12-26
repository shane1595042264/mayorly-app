// The founder's own font, made of the letters drawn on mayorly-assets' sheets by `npm run art`
// (lib/font.mjs there) once every letter the app needs is on them. Until then there is no file and
// nothing here does anything. An em is ten of its pixels, so it is worn at 10, 20, 30 px and on,
// where each falls on whole pixels of the screen (styles/ownfont.css); a letter it does not have
// (a Chinese title) comes from the usual one.
const files = import.meta.glob<string>('../assets/art/*.ttf', { eager: true, query: '?url', import: 'default' })

export const OWN_FONT: string | undefined = Object.values(files)[0]

/** Has the page wear it: `html.own-font` once it can be drawn with, never before, so nothing jumps to it half loaded. */
export function wearOwnFont(url = OWN_FONT) {
  if (!url) return
  const face = new FontFace('Mayorly', `url("${url}")`)
  face.load().then(
    () => {
      document.fonts.add(face)
      document.documentElement.classList.add('own-font')
    },
    (err) => console.warn('[font] could not be read', err),
  )
}
