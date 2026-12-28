import { describe, expect, it } from 'vitest'
import { regionOf, usHolidaysHere } from './region'

describe('US holidays', () => {
  it('are days off by themselves in the US, and where nothing says where it is', () => {
    expect(['US', 'us', 'PR', '', null, undefined].map(usHolidaysHere)).toEqual([true, true, true, true, true, true])
    expect(['DE', 'GB', 'CN', 'CA'].map(usHolidaysHere)).toEqual([false, false, false, false])
  })
  it('go by the region of a tag, never by its language', () => {
    expect(['de-CH', 'en-GB', 'zh-Hans-CN', 'en', 'not a tag'].map(regionOf)).toEqual(['CH', 'GB', 'CN', null, null])
  })
})
