import { describe, expect, it } from 'vitest'

import { clockShift, timezoneShort } from './timezones'

const winter = new Date('2026-12-26T03:00:00Z')

describe('clockShift', () => {
  it('says what nine in the morning becomes', () => {
    expect(clockShift('Asia/Jakarta', 'Asia/Makassar', winter)).toEqual({
      before: '09.00',
      after: '10.00',
      day: 'same',
    })
    expect(clockShift('Asia/Jakarta', 'Asia/Kolkata', winter)?.after).toBe('07.30')
  })

  it('says when that is on another day', () => {
    expect(clockShift('Asia/Jakarta', 'America/Los_Angeles', winter)).toEqual({
      before: '09.00',
      after: '18.00',
      day: 'before',
    })
    expect(clockShift('America/Los_Angeles', 'Asia/Jakarta', winter)).toEqual({
      before: '09.00',
      after: '00.00',
      day: 'after',
    })
  })

  it('is nothing between zones with the same clock all year', () => {
    expect(clockShift('Asia/Jakarta', 'Asia/Pontianak', winter)).toBeUndefined()
    // London has summer time and Accra does not.
    expect(clockShift('Africa/Accra', 'Europe/London', winter)?.after).toBe('10.00')
  })
})

it('has a short name for the zones of Indonesia', () => {
  expect(timezoneShort('Asia/Jayapura')).toBe('WIT')
  expect(timezoneShort('Asia/Kuala_Lumpur')).toBe('Asia/Kuala Lumpur')
})
