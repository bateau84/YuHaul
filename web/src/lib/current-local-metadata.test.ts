import { describe, expect, it } from 'vitest'
import { currentLocalObservedAt, currentLocalUnavailableLabel } from './current-local-metadata'

describe('currentLocalObservedAt', () => {
  // Local wall-clock instants, so the expectations hold in any time zone.
  const now = new Date(2026, 11, 11, 12, 0, 0)
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString()

  it('says "today at" for an observation from the same local day', () => {
    expect(currentLocalObservedAt(at(2026, 11, 11, 6, 3), now, 'en-GB')).toEqual({ iso: at(2026, 11, 11, 6, 3), text: 'today at 06:03' })
  })

  it('gives day and month for an earlier day this year, and the year otherwise', () => {
    expect(currentLocalObservedAt(at(2026, 11, 3, 6, 3), now, 'en-GB')?.text).toBe('3 Dec at 06:03')
    expect(currentLocalObservedAt(at(2025, 11, 3, 6, 3), now, 'en-GB')?.text).toBe('3 Dec 2025 at 06:03')
  })

  it('never shows the raw value; the time element carries RFC 3339 without nanoseconds', () => {
    const observed = currentLocalObservedAt('2024-02-29T23:59:59.123456789Z', now, 'en-GB')
    expect(observed?.iso).toBe('2024-02-29T23:59:59.123Z')
    expect(observed?.text).not.toContain('T23')
    expect(currentLocalObservedAt('2026-11-07T10:15:30-08:00', now, 'en-GB')?.iso).toBe('2026-11-07T18:15:30.000Z')
  })

  it.each([
    undefined,
    null,
    '',
    'not-a-time',
    '2026-02-30T10:15:30Z',
    '2026-11-07T24:00:00Z',
    '2026-11-07T10:60:30Z',
    '2026-11-07T10:15:60Z',
    '2026-11-07T10:15:30+24:00',
    '2026-11-07T10:15:30+01:60',
  ])('omits absent or invalid source times (%s)', (value) => {
    expect(currentLocalObservedAt(value)).toBeUndefined()
  })
})

describe('currentLocalUnavailableLabel', () => {
  it('qualifies unavailable, expired, and withheld states by field', () => {
    expect(currentLocalUnavailableLabel('title', 'unknown')).toBe('Video title unavailable')
    expect(currentLocalUnavailableLabel('channel_name', 'known_expired')).toBe('Source channel name unavailable — local metadata expired')
    expect(currentLocalUnavailableLabel('duration_seconds', 'withheld')).toBe('Duration unavailable for display')
  })
})
