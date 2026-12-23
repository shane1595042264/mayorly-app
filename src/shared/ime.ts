interface Key { key: string; keyCode: number; nativeEvent: { isComposing: boolean } }

/**
 * Enter, as a box that adds or keeps what is typed means it. The Enter that ends a Chinese or Japanese
 * composition is the input method's: Chromium says so with `isComposing`, WebKit sends it once the
 * composition is over and says so only by its keyCode.
 */
export const isEnter = (e: Key): boolean => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229
