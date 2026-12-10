import { describe, expect, it } from 'vitest'
import { skyForTime } from './sky'

const at = (m: number, day: number, h: number, min: number) => new Date(2026, m - 1, day, h, min)

describe('skyForTime (design §6.5 monthly table)', () => {
  it.each([
    // December: morning 08:15, day 10:15, dusk 14:15, night 16:00
    [at(12, 9, 8, 14), 'night'],
    [at(12, 9, 8, 15), 'morning'],
    [at(12, 9, 10, 14), 'morning'],
    [at(12, 9, 10, 15), 'day'],
    [at(12, 9, 14, 15), 'dusk'],
    [at(12, 9, 15, 59), 'dusk'],
    [at(12, 9, 16, 0), 'night'],
    [at(12, 9, 23, 10), 'night'],
    [at(12, 9, 0, 0), 'night'],
    // January: dusk from 14:30
    [at(1, 15, 14, 29), 'day'],
    [at(1, 15, 14, 30), 'dusk'],
    // June: night from 23:45, morning from 03:00
    [at(6, 23, 23, 44), 'dusk'],
    [at(6, 23, 23, 45), 'night'],
    [at(6, 24, 2, 59), 'night'],
    [at(6, 24, 3, 0), 'morning'],
  ])('%s → %s', (date, sky) => {
    expect(skyForTime(date).sky).toBe(sky)
  })

  it('uses the light-night sky for June and July nights only', () => {
    expect(skyForTime(at(6, 23, 23, 50))).toEqual({ sky: 'night', lightNight: true })
    expect(skyForTime(at(7, 1, 1, 0))).toEqual({ sky: 'night', lightNight: true })
    expect(skyForTime(at(7, 31, 23, 30))).toEqual({ sky: 'night', lightNight: true })
    expect(skyForTime(at(5, 31, 23, 0))).toEqual({ sky: 'night', lightNight: false })
    expect(skyForTime(at(8, 1, 23, 0))).toEqual({ sky: 'night', lightNight: false })
    // Light night is a night sky only; a June day is a normal day.
    expect(skyForTime(at(6, 23, 12, 0))).toEqual({ sky: 'day', lightNight: false })
  })
})
