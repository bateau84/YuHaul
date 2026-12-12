import { describe, expect, it } from 'vitest'
import { daysToChristmasEve, isWinterSolstice, outfitForDate, stageOutfitForDate, westernEaster } from './calendar'

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day, 12, 0)
const ymd = (x: Date) => [x.getFullYear(), x.getMonth() + 1, x.getDate()]

describe('westernEaster', () => {
  it.each([
    [2024, [2024, 3, 31]],
    [2025, [2025, 4, 20]],
    [2026, [2026, 4, 5]],
    [2027, [2027, 3, 28]],
    [2038, [2038, 4, 25]], // latest possible
    [2285, [2285, 3, 22]], // earliest possible
  ])('%i', (year, expected) => {
    expect(ymd(westernEaster(year))).toEqual(expected)
  })
})

describe('outfitForDate (design §6.4, both ends inclusive)', () => {
  it.each([
    // New Year 29 Dec – 2 Jan, beating Christmas and deep winter
    [d(2026, 12, 28), 'christmas'],
    [d(2026, 12, 29), 'new-year'],
    [d(2026, 12, 31), 'new-year'],
    [d(2027, 1, 1), 'new-year'],
    [d(2027, 1, 2), 'new-year'],
    [d(2027, 1, 3), 'deep-winter'],
    [d(2027, 2, 28), 'deep-winter'],
    [d(2028, 2, 29), 'deep-winter'],
    [d(2027, 3, 1), 'spring'],
    // Easter 2026: Palm Sunday 29 Mar – Easter Monday 6 Apr
    [d(2026, 3, 28), 'spring'],
    [d(2026, 3, 29), 'easter'],
    [d(2026, 4, 5), 'easter'],
    [d(2026, 4, 6), 'easter'],
    [d(2026, 4, 7), 'spring'],
    [d(2026, 5, 16), 'spring'],
    [d(2026, 5, 17), 'may17'],
    [d(2026, 5, 18), 'spring'],
    [d(2026, 5, 31), 'spring'],
    [d(2026, 6, 1), 'summer'],
    [d(2026, 6, 22), 'summer'],
    [d(2026, 6, 23), 'midsummer'],
    [d(2026, 6, 24), 'summer'],
    [d(2026, 8, 31), 'summer'],
    [d(2026, 9, 1), 'autumn'],
    [d(2026, 10, 24), 'autumn'],
    [d(2026, 10, 25), 'halloween'],
    [d(2026, 10, 28), 'halloween'],
    [d(2026, 10, 31), 'halloween'],
    [d(2026, 11, 1), 'autumn'],
    [d(2026, 11, 30), 'autumn'],
    [d(2026, 12, 1), 'christmas'],
    [d(2026, 12, 12), 'christmas'],
    [d(2026, 12, 13), 'lucia'], // Lucia day replaces the Christmas outfit for the day
    [d(2027, 12, 13), 'lucia'],
    [d(2026, 12, 14), 'christmas'],
    [d(2026, 12, 21), 'christmas'], // solstice keeps the Christmas outfit
  ])('%s → %s', (date, outfit) => {
    expect(outfitForDate(date)).toBe(outfit)
  })

  it('uses the local date at both ends of the day', () => {
    expect(outfitForDate(new Date(2026, 11, 28, 23, 59))).toBe('christmas')
    expect(outfitForDate(new Date(2026, 11, 29, 0, 0))).toBe('new-year')
  })
})

describe('solstice and the Christmas countdown', () => {
  it('21 December only is the winter solstice', () => {
    expect(isWinterSolstice(d(2026, 12, 21))).toBe(true)
    expect(isWinterSolstice(d(2026, 12, 20))).toBe(false)
    expect(isWinterSolstice(d(2026, 6, 21))).toBe(false)
  })
  it('counts days to Christmas Eve from 1 to 23 December', () => {
    expect(daysToChristmasEve(d(2026, 12, 1))).toBe(23)
    expect(daysToChristmasEve(d(2026, 12, 9))).toBe(15)
    expect(daysToChristmasEve(d(2026, 12, 23))).toBe(1)
    expect(daysToChristmasEve(d(2026, 12, 24))).toBeNull()
    expect(daysToChristmasEve(d(2026, 11, 30))).toBeNull()
  })
})

describe('stage Santa selection', () => {
  it('uses Santa only on 24–25 December when seasonal outfits are enabled', () => {
    for (const day of [23, 24, 25, 26]) {
      const date = d(2026, 12, day)
      expect(stageOutfitForDate(date, true)).toBe(day === 24 || day === 25 ? 'santa' : 'christmas')
      expect(stageOutfitForDate(date, false)).toBeNull()
      expect(outfitForDate(date)).toBe('christmas') // postcard calendar remains ordinary Christmas
    }
    expect(stageOutfitForDate(d(2026, 12, 13), true)).toBe('lucia')
    expect(stageOutfitForDate(d(2026, 12, 24), false, 'spring')).toBe('spring')
    expect(stageOutfitForDate(d(2026, 12, 24), true, null)).toBeNull()
    expect(stageOutfitForDate(new Date(2026, 11, 23, 23, 59), true)).toBe('christmas')
    expect(stageOutfitForDate(new Date(2026, 11, 24, 0, 0), true)).toBe('santa')
    expect(stageOutfitForDate(new Date(2026, 11, 25, 23, 59), true)).toBe('santa')
    expect(stageOutfitForDate(new Date(2026, 11, 26, 0, 0), true)).toBe('christmas')
  })
})
