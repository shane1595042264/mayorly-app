import { describe, expect, it } from 'vitest'
import { answerAloud } from './said'

const said = (text: string) => answerAloud(text).join(' ')

describe('an answer read out loud', () => {
  it('says a temperature below zero as one', () => {
    for (const minus of ['−', '-', '–']) expect(said(`It is **${minus}5 °C** in Chicago.`)).toBe('It is minus 5 degrees Celsius in Chicago.')
    expect(said('Water boils at 212°F (100°C).')).toBe('Water boils at 212 degrees Fahrenheit, 100 degrees Celsius.')
    expect(said('It is at 40.7° N.')).toBe('It is at 40.7 degrees N.')
  })

  it('says a part of something as one, and leaves days alone', () => {
    for (const [as, x] of [
      ['Use 1/2 cup of sugar and 3/4 teaspoon of salt.', 'Use one half cup of sugar and three quarters teaspoon of salt.'], ['Use ½ cup, or 1 ½.', 'Use one half cup, or 1 and a half.'],
      ['Use 1 1/2 cups and 2¾ spoons.', 'Use 1 and a half cups and 2 and three quarters spoons.'], ['I give it 9/10.', 'I give it nine out of ten.'],
      ['He was born on 4/12/1961.', 'He was born on 4/12/1961.'], ['It was 9/11.', 'It was nine eleven.'], ['They have 24/7 support.', 'They have twenty four seven support.'], ['Milk and/or eggs at 80 km/h.', 'Milk and/or eggs at 80 km/h.'],
    ]) expect(said(as)).toBe(x)
  })

  it('says from where to where, and leaves numbers with a dash in them alone', () => {
    for (const [as, x] of [
      ['Boil it for 6–7 minutes.', 'Boil it for 6 to 7 minutes.'], ['Boil it for 6-7 minutes.', 'Boil it for 6 to 7 minutes.'], ['It is open 9:00 AM–5:00 PM.', 'It is open 9:00 AM to 5:00 PM.'], ['It costs $5–$10.', 'It costs $5 to $10.'], ['Up 10-15% from 1914-1918.', 'Up 10 to 15% from 1914 to 1918.'],
      ['Room temperature is 20–25 °C.', 'Room temperature is 20 to 25 degrees Celsius.'], ['They won 112–104.', 'They won 112 to 104.'],
      ['Call 555-1234 or 1-800-555-0199.', 'Call 555-1234 or 1-800-555-0199.'], ['Since 2026-12-24.', 'Since 2026-12-24.'], ['COVID-19 and GPT-6, dial 9-1-1.', 'COVID-19 and GPT-6, dial 9-1-1.'],
    ]) expect(said(as)).toBe(x)
  })

  it('says a sum', () => {
    for (const [as, x] of [
      ['12 × 12 = 144.', '12 times 12 equals 144.'], ['144 ÷ 12 is 12, and 2 * 3 is 6.', '144 divided by 12 is 12, and 2 times 3 is 6.'], ['2 + 2 = 4, 5 - 3 = 2.', '2 plus 2 equals 4, 5 minus 3 equals 2.'],
      ['Light covers 1.5 × 10⁸ km.', 'Light covers 1.5 times 10 to the power of 8 km.'], ['It is 10^-9 m.', 'It is 10 to the power of minus 9 m.'], ['E = mc²', 'E equals mc squared'], ['H₂O is water.', 'H2O is water.'],
      ['It is >90%, ≤ 5 kg and about ~3 m.', 'It is more than 90%, at most 5 kg and about 3 m.'], ['≈ 150 million km', 'about 150 million km'], ['A ratio of 1:1.', 'A ratio of 1 to 1.'], ['It is 5 µm.', 'It is 5 micrometers.'], ['π is 3.14.', 'pi is 3.14.'],
      ['It costs ¥500, or ₹2 million.', 'It costs 500 yen, or 2 million rupees.'],
    ]) expect(said(as)).toBe(x)
  })

  it('takes a breath where the eye sees a mark, and says nothing of where it was read', () => {
    for (const [as, x] of [
      ['Go to **Settings > General > About**.', 'Go to Settings, General, About.'], ['Yes — and no.', 'Yes, and no.'], ['They won 5 to 4 (their fifth in a row), says NASA.', 'They won 5 to 4, their fifth in a row, says NASA.'],
      ['It is 150 million km.[[1]](https://a.org) Light takes 8 minutes.[[2]](https://b.org)', 'It is 150 million km. Light takes 8 minutes.'], ['It is far. ([science.nasa.gov](https://science.nasa.gov/sun?utm_source=openai))', 'It is far.'], ['It is far【1†source】.', 'It is far.'],
    ]) expect(said(as)).toBe(x)
  })

  it('is nothing where an English voice could say but the figures', () => {
    for (const x of ['太阳离地球大约 150 公里。', 'Расстояние около 150 миллионов километров.', '```\nls -la\n```', '| a | b |\n|---|---|\n| 1 | 2 |', '']) expect(answerAloud(x)).toEqual([])
    // One foreign sentence among others is left out, and no more than that.
    expect(answerAloud('It means the sun. In Chinese that is a common word. 太阳很远。')).toEqual(['It means the sun.', 'In Chinese that is a common word.'])
  })
})
