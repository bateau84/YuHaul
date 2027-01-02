import { describe, expect, it } from 'vitest'
import type { QuotaDay, QuotaForecast } from '../api/analytics'
import { buildQuotaInsights } from '../api/mock-quota'
import { setYuPrefs } from '../yu/prefs'
import {
  callsCovered, countText, dayButtonParts, notRecordedTotals,
  chosenDay, dayButtonName, dayInterval, didntSucceedText, failedLead, failedTotals, fitText, hourSummary, niceCeil,
  pastDayText, quotaBubble, resetScheduleLine, shareText, spenderName, typical, usedUp, whenText, whereLead,
} from './quota'

// Oslo viewer, 15:40 on quota day Fri 11 Dec (ADR-047's example).
const fmt = { locale: 'en-GB', timeZone: 'Europe/Oslo' }
const now = new Date('2026-12-11T14:40:00Z')
const est = { median: 404, min: 288, max: 905, hauls: 7, left_out: 1 }

function forecast(p: Partial<QuotaForecast>): QuotaForecast {
  return {
    state: 'fits', schedule_state: 'on', next_haul_at: '2026-12-11T18:00:00+01:00', next_haul_after_reset: false,
    compared_with: 'remaining', remaining: 9208, reset_at: '2026-12-12T08:00:00Z', estimate: est, ...p,
  }
}

describe('the fit states (§9.7)', () => {
  it('fits: the next haul should fit, with the median rounded to 10', () => {
    const t = fitText(forecast({}), 10000, now, fmt)
    expect(t.symbol).toBe('✓')
    expect(t.first).toBe('Yes. The 18:00 haul should fit.')
    expect(t.lines).toEqual([
      "A haul has needed about 400 units, based on your last 7 hauls that weren't cut short by quota (they used 288 to 905). 9,208 are left until the reset at 09:00.",
    ])
  })

  it('tight: may not fit, with the holding-bay sentence', () => {
    const t = fitText(forecast({ state: 'tight', remaining: 610 }), 10000, now, fmt)
    expect(t.symbol).toBe('◷')
    expect(t.first).toBe('The 18:00 haul may not fit.')
    expect(t.lines[0]).toBe("A haul has needed about 400 units, but the biggest of your last 7 hauls that weren't cut short by quota needed 905, and 610 are left until 09:00.")
    expect(t.lines[1]).toBe("If it runs out, videos it has found but can't check or deliver wait in the holding bay. The first haul after the reset picks them up and scans the channels this one didn't reach.")
  })

  it("won't fit, with units left and with none left", () => {
    const some = fitText(forecast({ state: 'not_enough', remaining: 120 }), 10000, now, fmt)
    expect(some.symbol).toBe('▲')
    expect(some.first).toBe("The 18:00 haul probably won't fit.")
    expect(some.lines[0]).toBe("120 units are left until 09:00, and each of your last 7 hauls that weren't cut short by quota needed at least 288.")
    const none = fitText(forecast({ state: 'not_enough', remaining: 0 }), 10000, now, fmt)
    expect(none.first).toBe("The 18:00 haul won't get any quota until 09:00.")
    expect(none.lines).toEqual(["It can't scan channels or check videos before then. The first haul after the reset picks up the videos in the holding bay and scans your channels."])
  })

  it('after the reset, and may not fit or won\'t fit when the full limit is below the largest haul', () => {
    const after = forecast({ state: 'after_reset', next_haul_at: '2026-12-12T10:00:00+01:00', next_haul_after_reset: true, compared_with: 'limit' })
    const t = fitText(after, 10000, now, fmt)
    expect(t).toMatchObject({ symbol: '✓', first: 'The next haul is after the reset.', lines: ['It starts at 10:00 tomorrow, after the reset at 09:00, with the full 10,000 units.'] })
    const tight = fitText({ ...after, state: 'tight' }, 600, now, fmt)
    expect(tight).toMatchObject({ symbol: '◷', first: 'The 10:00 tomorrow haul may not fit.' })
    expect(tight.lines).toEqual([
      "It starts at 10:00 tomorrow, after the reset at 09:00, with the full 600 units. A haul has needed about 400 units, but the biggest of your last 7 hauls that weren't cut short by quota needed 905.",
      "If it runs out, videos it has found but can't check or deliver wait in the holding bay. A later haul picks them up and scans the channels this one didn't reach.",
    ])
    const wont = fitText({ ...after, state: 'not_enough' }, 200, now, fmt)
    expect(wont).toMatchObject({ symbol: '▲', first: "The 10:00 tomorrow haul probably won't fit." })
    expect(wont.lines).toEqual([
      "It starts at 10:00 tomorrow, after the reset at 09:00, with the full 200 units, and each of your last 7 hauls that weren't cut short by quota needed at least 288.",
      "If it runs out, videos it has found but can't check or deliver wait in the holding bay. A later haul picks them up and scans the channels this one didn't reach.",
    ])
  })

  it('no daily limit: says so, quotes the estimate and links to Settings', () => {
    const t = fitText(forecast({ remaining: 0 }), 0, now, fmt)
    expect(t).toMatchObject({ symbol: '', first: 'No daily limit is set.', settingsLink: true })
    expect(t.lines).toEqual([
      "A haul has needed about 400 units, based on your last 7 hauls that weren't cut short by quota (they used 288 to 905). Without a limit, YuHaul can't tell how much of YouTube's quota is left.",
    ])
    expect(fitText(forecast({ state: 'no_estimate', estimate: null, remaining: 0 }), 0, now, fmt).lines).toEqual([
      "Without a limit, YuHaul can't tell how much of YouTube's quota is left.",
    ])
    expect(fitText(forecast({}), 10000, now, fmt).settingsLink).toBeFalsy()
  })

  it('no estimate yet', () => {
    const t = fitText(forecast({ state: 'no_estimate', estimate: null, compared_with: null }), 10000, now, fmt)
    expect(t.first).toBe('Not enough hauls to estimate yet.')
    expect(t.lines).toEqual(['Fewer than 3 of your recent hauls ran without being cut short by quota. 9,208 units are left until 09:00.'])
  })

  it('scheduling off, stopped and unknown states; with and without an estimate', () => {
    const off = forecast({ state: 'scheduling_off', schedule_state: 'off', next_haul_at: null, compared_with: null })
    expect(fitText(off, 10000, now, fmt)).toMatchObject({ first: 'Scheduling is off.', lines: ['A haul you start yourself has needed about 400 units. 9,208 are left until 09:00.'] })
    expect(fitText({ ...off, schedule_state: 'stopped_zone_invalid' }, 10000, now, fmt).first).toBe('Scheduled hauls are stopped.')
    expect(fitText({ ...off, estimate: null }, 10000, now, fmt).lines).toEqual(['9,208 are left until 09:00.'])
  })

  it('the reset time unknown says "the reset" without a time', () => {
    expect(fitText(forecast({ reset_at: null }), 10000, now, fmt).lines[0]).toContain('9,208 are left until the reset.')
  })

  it('a past day replaces the panel with its facts', () => {
    const day = buildQuotaInsights(now, '2026-12-08').day
    expect(pastDayText(day, 10000, fmt)).toEqual([
      'Tue 8 Dec: the quota was used up at 15:12.',
      'YouTube refused the first call at 15:12, during haul 105.',
    ])
    expect(pastDayText({ ...day, first_quota_refusal: { at: day.first_quota_refusal!.at, run_id: null } }, 10000, fmt)[1]).toMatch(/outside a haul\.$/)
    expect(pastDayText({ ...day, first_quota_refusal: null, units: 612 }, 10000, fmt)).toEqual(['Tue 8 Dec: 612 units used.'])
  })

  it('{time} says tomorrow for the next calendar day in the viewer zone', () => {
    expect(whenText('2026-12-11T18:00:00+01:00', now, fmt)).toBe('18:00')
    expect(whenText('2026-12-12T06:00:00+01:00', now, fmt)).toBe('06:00 tomorrow')
  })

  it("Yu's bubble follows the state and gives way to Out of fuel at 0", () => {
    expect(quotaBubble(forecast({ remaining: 0 }), 0, 0, now, fmt, 792)).toBe("792 units used today. No daily limit is set, so I can't tell how much quota is left.")
    expect(quotaBubble(forecast({}), 9208, 10000, now, fmt)).toBe('Plenty of quota left: 9,208 units until 09:00. The 18:00 haul usually needs about 400.')
    expect(quotaBubble(forecast({ state: 'tight', remaining: 610 }), 610, 10000, now, fmt)).toBe('Quota is getting low: 610 units left until 09:00. The 18:00 haul may not fit.')
    expect(quotaBubble(forecast({ state: 'not_enough', remaining: 120 }), 120, 10000, now, fmt)).toBe("I'm nearly out of quota: 120 units left until 09:00.")
    expect(quotaBubble(forecast({ state: 'no_estimate', estimate: null }), 9208, 10000, now, fmt)).toBe("9,208 units of today's quota left until 09:00.")
    expect(quotaBubble(forecast({ state: 'not_enough', remaining: 0 }), 0, 10000, now, fmt)).toBeNull()
  })

  it('rounds {typical} to the nearest 10', () => {
    expect([typical(404), typical(405), typical(251)]).toEqual([400, 410, 250])
  })
})

describe('the day picker', () => {
  const q = buildQuotaInsights(now)
  it('names each day for assistive technology', () => {
    const [first] = q.days
    expect(dayButtonName(q.days[13], q.day.date, q.days[12].date, 10000, fmt)).toBe('Today, Fri 11 Dec: 792 units used')
    expect(dayButtonName(q.days[12], q.day.date, q.days[12].date, 10000, fmt)).toMatch(/^Yesterday, Thu 10 Dec: [\d,]+ units used$/)
    expect(dayButtonName(q.days[10], q.day.date, q.days[12].date, 10000, fmt)).toBe('Tue 8 Dec: 10,000 units used, quota used up')
    expect(dayButtonName(first, q.day.date, q.days[12].date, 10000, fmt)).toBe('Sat 28 Nov: nothing used')
  })
  it('marks a day used up by a quota refusal or by reaching the limit', () => {
    expect(usedUp({ units: 10, quota_refusals: 1 }, 10000)).toBe(true)
    expect(usedUp({ units: 10000, quota_refusals: 0 }, 10000)).toBe(true)
    expect(usedUp({ units: 9999, quota_refusals: 0 }, 10000)).toBe(false)
    expect(usedUp({ units: 99999, quota_refusals: 0 }, 0)).toBe(false)
  })
  it('accepts only a listed past day from the URL; anything else is today', () => {
    expect(chosenDay('2026-12-08', q.days, q.day.date)).toBe('2026-12-08')
    expect(chosenDay(q.day.date, q.days, q.day.date)).toBe(q.day.date)
    expect(chosenDay('2026-11-01', q.days, q.day.date)).toBe(q.day.date)
    expect(chosenDay('nonsense', q.days, q.day.date)).toBe(q.day.date)
    expect(chosenDay(null, q.days, q.day.date)).toBe(q.day.date)
  })
  it("shows the quota day's start and end in the viewer's time", () => {
    expect(dayInterval(q.day, now, fmt)).toBe('09:00 today to 09:00 tomorrow, your time')
    expect(dayInterval({ ...q.day, is_today: false, starts_at: '2026-12-08T08:00:00Z', ends_at: '2026-12-09T08:00:00Z' }, now, fmt))
      .toBe('8 Dec 09:00 to 9 Dec 09:00, your time')
    expect(resetScheduleLine(q.day)).toBe("YouTube's quota day starts at midnight Pacific Time.")
    expect(resetScheduleLine({ starts_at: '2026-12-10T23:00:00Z', reset_zone: 'Europe/Oslo' })).toBe("YouTube's quota day starts at 00:00 Europe/Oslo.")
  })
  it('keeps Pacific-midnight wording independent of the selected display format', () => {
    setYuPrefs({ timeFormat: '12-hour' })
    try {
      expect(resetScheduleLine(q.day)).toBe("YouTube's quota day starts at midnight Pacific Time.")
      expect(resetScheduleLine({ starts_at: '2026-12-10T23:00:00Z', reset_zone: 'Europe/Oslo' }))
        .toBe("YouTube's quota day starts at 12:00 am Europe/Oslo.")
    } finally {
      setYuPrefs({ timeFormat: 'default' })
    }
  })
})

describe('daylight-saving hours', () => {
  it('labels a 23-hour and a 25-hour quota day hour by hour in the viewer zone', () => {
    const spring = buildQuotaInsights(new Date('2026-03-08T20:00:00Z'), null, { hours: 23 }).day
    expect(spring.hours).toHaveLength(23)
    const autumn = buildQuotaInsights(new Date('2026-11-01T20:00:00Z'), null, { hours: 25 }).day
    expect(autumn.hours).toHaveLength(25)
    // The 25 buckets of 1 Nov start at 07:00Z: in Oslo 08:00, then the Pacific
    // repeat hour adds the 25th bucket at 08:00 the next day.
    const start = Date.parse('2026-11-01T07:00:00Z')
    const s = hourSummary({ ...autumn, hours: autumn.hours.map((h, k) => ({ ...h, starts_at: new Date(start + k * 3600_000).toISOString(), activities: k === 0 || k === 24 ? [{ activity: 'discovery', units: 5, calls: 5 }] : [] })) }, fmt)
    expect(s).toBe('Units by hour today so far: 08:00 5, 08:00 5; nothing in the other hours.')
  })
  it('summarises the hours with spending, or the busiest when more than 8', () => {
    const day = buildQuotaInsights(now).day
    expect(hourSummary(day, fmt)).toBe('Units by hour today so far: 09:00 2, 10:00 471, 12:00 319; nothing in the other hours.')
    const busy: QuotaDay = { ...day, hours: day.hours.map((h, k) => ({ ...h, activities: [{ activity: 'discovery', units: k === 5 ? 50 : 1, calls: 1 }] })) }
    expect(hourSummary(busy, fmt)).toBe('Units by hour today so far: 24 hours had spending; the busiest was 14:00 with 50 units. Who spent it lists every haul and activity.')
    expect(hourSummary({ ...day, is_today: false, date: '2026-12-08' }, fmt)).toMatch(/^Units by hour on Tue 8 Dec:/)
  })
  it('rounds the chart scale up to a round number', () => {
    expect([niceCeil(471), niceCeil(1), niceCeil(1001), niceCeil(200)]).toEqual([500, 1, 2000, 200])
  })
})

describe('"result not recorded" is never counted as failed', () => {
  const day = buildQuotaInsights(now).day
  it('leaves not_recorded out of the failed totals', () => {
    expect(failedTotals(day)).toEqual({ units: 54, calls: 5 })
  })
  it('never says "none" when results are unknown', () => {
    expect(didntSucceedText({ failed: { units: 0, calls: 0 }, not_recorded: { units: 0, calls: 0 } })).toBe('none')
    expect(didntSucceedText({ failed: { units: 0, calls: 0 }, not_recorded: { units: 69, calls: 69 } })).toBe('none known')
    expect(didntSucceedText({ failed: { units: 54, calls: 5 }, not_recorded: { units: 68, calls: 68 } }, fmt)).toBe('◷ 5 calls · 54 units')
  })
  it('only claims every call succeeded when every call has a result', () => {
    const onlyUnrecorded = { ...day, outcomes: day.outcomes.filter((o) => o.outcome === 'success' || o.outcome === 'not_recorded') }
    expect(failedLead(onlyUnrecorded, fmt)).toBe('No call with a recorded result failed today.')
    expect(failedLead(onlyUnrecorded, fmt)).not.toContain('✓')
    const allRecorded = { ...day, outcomes: day.outcomes.filter((o) => o.outcome === 'success') }
    expect(failedLead(allRecorded, fmt)).toBe('✓ Every call today succeeded.')
  })
  it('leads with the failed share and the call that had most of it', () => {
    expect(failedLead(day, fmt)).toBe('54 units (7 %) went on 5 calls that didn\'t succeed. Most of them (50 units) were 1 call of “Adding a video to a playlist”.')
  })
})

describe('names and shares', () => {
  it('names hauls by type and outside-haul activities', () => {
    const base = { kind: 'haul' as const, first_at: null, last_at: null, units: 1, calls: 1, failed: { units: 0, calls: 0 }, not_recorded: { units: 0, calls: 0 }, activities: [] }
    expect(spenderName({ ...base, run_id: 112, run_type: 'manual' })).toBe('Haul 112 (manual)')
    expect(spenderName({ ...base, run_id: 114, run_type: 'dry_run' })).toBe('Test drive 114')
    expect(spenderName({ ...base, run_id: 9, run_type: null })).toBe('Haul 9')
    expect(spenderName({ ...base, kind: 'outside_haul', activity: 'playlist_list' })).toBe('Playlist list loaded (you pressed Load or Refresh from YouTube)')
  })
  it('shows shares with one decimal and <0.1 %', () => {
    expect([shareText(650, 792), shareText(1, 2000), shareText(0, 10)]).toEqual(['82.1 %', '<0.1 %', '0 %'])
  })
  it('leads "Where it went" with the call that took at least half', () => {
    expect(whereLead(buildQuotaInsights(now).day, fmt)).toBe('Adding videos to playlists costs 50 units each, so today\'s 13 additions used 82 % of what was spent. Everything else costs 1 unit a call.')
  })
})

describe('review fixes', () => {
  it('splits a day button into weekday and day number in any locale', () => {
    expect(dayButtonParts('2026-12-08', { locale: 'en-US' })).toEqual({ weekday: 'Tue', day: '8' })
    expect(dayButtonParts('2026-12-08', { locale: 'en-GB' })).toEqual({ weekday: 'Tue', day: '8' })
    expect(dayButtonParts('2026-11-28', { locale: 'en-US' })).toEqual({ weekday: 'Sat', day: '28' })
  })
  it('counts with the right plural', () => {
    expect([countText(1, 'call'), countText(2, 'call'), countText(1, 'unit'), countText(1000, 'unit')]).toEqual(['1 call', '2 calls', '1 unit', '1,000 units'])
  })
  it('lists each call once in "Calls it covers", merged across HTTP statuses', () => {
    expect(callsCovered({ outcome: 'transient', units: 6, calls: 6, first_at: null, last_at: null, operations: [
      { operation_type: 'playlist_items_list', http_status: 503, units: 3, calls: 3 },
      { operation_type: 'videos_list', http_status: 500, units: 1, calls: 1 },
      { operation_type: 'playlist_items_list', http_status: null, units: 2, calls: 2 },
    ] })).toEqual([
      { name: 'Reading channel uploads', calls: 5, units: 5 },
      { name: 'Reading video details', calls: 1, units: 1 },
    ])
  })
  it('totals unrecorded calls as calls, not units', () => {
    const day = buildQuotaInsights(now).day
    const withUnits = { ...day, outcomes: day.outcomes.map((o) => (o.outcome === 'not_recorded' ? { ...o, units: 500, calls: 137 } : o)) }
    expect(notRecordedTotals(withUnits)).toEqual({ units: 500, calls: 137 })
  })
})
