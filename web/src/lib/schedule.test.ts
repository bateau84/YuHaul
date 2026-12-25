import { describe, expect, it, vi } from 'vitest'
import {
  boardNextHaul,
  dayAt,
  nextHaulLine,
  offsetText,
  readyText,
  richText,
  richTextNarrow,
  zonePlace,
  saveSuccessMessage,
  scheduleZoneLabel,
  stoppedWarning,
  zoneControl,
  zoneLine,
  type ScheduleStatus,
} from './schedule'

const L = 'en-GB'
const oslo = (next: string | null, state = 'on'): ScheduleStatus => ({
  state,
  enabled: state !== 'off',
  next_run_at: next,
  zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: 3600 },
})
const serverUTC = (next: string | null): ScheduleStatus => ({
  state: 'on',
  enabled: true,
  next_run_at: next,
  zone: { source: 'server', name: 'UTC', utc_offset_seconds: 0 },
})
// 06:30 Oslo on Monday 11 January 2027.
const now = new Date('2027-01-11T05:30:00Z')

describe('dayAt', () => {
  it('says today, tomorrow or the short date in the zone it describes', () => {
    expect(dayAt(new Date('2027-01-11T11:00:00Z'), { iana: 'Europe/Oslo' }, now, L)).toBe('today at 12:00')
    expect(dayAt(new Date('2027-01-11T23:30:00Z'), { iana: 'Europe/Oslo' }, now, L)).toBe('tomorrow at 00:30')
    expect(dayAt(new Date('2027-01-11T23:30:00Z'), { iana: 'America/Los_Angeles' }, now, L)).toBe('tomorrow at 15:30')
    expect(dayAt(new Date('2027-01-15T05:00:00Z'), { iana: 'Europe/Oslo' }, now, L)).toBe('Fri 15 Jan at 06:00')
    expect(dayAt(new Date('2028-01-14T05:00:00Z'), { iana: 'Europe/Oslo' }, now, L)).toBe('Fri 14 Jan 2028 at 06:00')
  })
  it('recognises tomorrow across New Year even when en-CA formats dates with slashes', () => {
    const RealFormat = Intl.DateTimeFormat
    const mock = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locale, options) {
      return new RealFormat(locale === 'en-CA' ? 'en-US' : locale, options)
    })
    try {
      const night = new Date('2026-12-31T22:30:00Z')
      const next = new Date('2027-01-01T17:00:00Z')
      expect(dayAt(next, { iana: 'UTC' }, night, L)).toBe('tomorrow at 17:00')
      expect(dayAt(next, { iana: 'Europe/Oslo' }, night, L)).toBe('tomorrow at 18:00')
    } finally {
      mock.mockRestore()
    }
  })
  it('formats a fixed offset when the zone has no name', () => {
    expect(dayAt(new Date('2027-01-11T11:00:00Z'), { offset: 3600 }, now, L)).toBe('today at 12:00')
  })
})

describe('offsetText', () => {
  it('writes signed hours and minutes', () => {
    expect(offsetText(3600)).toBe('UTC+01:00')
    expect(offsetText(-18000)).toBe('UTC-05:00')
    expect(offsetText(19800)).toBe('UTC+05:30')
    expect(offsetText(0)).toBe('UTC+00:00')
  })
})

describe('Board next haul line (§9.1)', () => {
  const line = (s: ScheduleStatus | undefined, viewer: string) => boardNextHaul(s, now, { viewerZone: { iana: viewer }, viewerName: viewer, locale: L })
  it('names the viewer zone only when its clock differs at that instant', () => {
    expect(richText(line(oslo('2027-01-11T12:00:00+01:00'), 'Europe/Oslo')!.content)).toBe('Next haul today at 12:00')
    expect(richText(line(oslo('2027-01-11T12:00:00+01:00'), 'Europe/Berlin')!.content)).toBe('Next haul today at 12:00')
    expect(richText(line(oslo('2027-01-12T06:00:00+01:00'), 'America/New_York')!.content)).toBe('Next haul tomorrow at 00:00 · America/New_York time')
  })
  it('at 480 px and narrower names the zone by its place (§9.1 "The phone fold")', () => {
    const l = line(oslo('2027-01-12T06:00:00+01:00'), 'America/New_York')!
    expect(richText(l.content)).toBe('Next haul tomorrow at 00:00 · America/New_York time')
    expect(richTextNarrow(l.content)).toBe('Next haul tomorrow at 00:00 · New York time')
    expect(richTextNarrow(line(oslo('2027-01-11T12:00:00+01:00'), 'Europe/Oslo')!.content)).toBe('Next haul today at 12:00')
  })
  it('says off, the stopped reasons, and nothing when unknown', () => {
    expect(richText(line({ ...oslo(null, 'off'), enabled: false }, 'Europe/Oslo')!.content)).toBe('Scheduling is off.')
    expect(line(oslo(null, 'zone_unavailable'), 'Europe/Oslo')).toMatchObject({ warn: true })
    expect(richText(line(oslo(null, 'zone_unavailable'), 'Europe/Oslo')!.content)).toBe("▲ Scheduled hauls stopped: the time zone can't be loaded")
    expect(richText(line(oslo(null, 'no_upcoming_time'), 'Europe/Oslo')!.content)).toBe('▲ Scheduled hauls stopped: no time in the coming year')
    expect(richText(line(oslo(null, 'expression_invalid'), 'Europe/Oslo')!.content)).toBe("▲ Scheduled hauls stopped: the saved schedule isn't valid")
    expect(richText(line(oslo(null, 'from_the_future'), 'Europe/Oslo')!.content)).toBe('▲ Scheduled hauls stopped: reason unknown')
    expect(line(undefined, 'Europe/Oslo')).toBeNull()
  })
  it('follows enabled and next_run_at for a server without state', () => {
    const old = { enabled: true, next_run_at: null, zone: oslo(null).zone } as ScheduleStatus
    expect(line(old, 'Europe/Oslo')).toBeNull()
    expect(richText(line({ ...old, next_run_at: '2027-01-11T12:00:00+01:00' }, 'Europe/Oslo')!.content)).toBe('Next haul today at 12:00')
  })
})

describe("Yu's Ready text (§6.3)", () => {
  const ready = (s: ScheduleStatus | undefined, viewer = 'Europe/Oslo') => readyText(s, now, { viewerZone: { iana: viewer }, viewerName: viewer, locale: L })
  it('says when the next haul is', () => {
    expect(ready(oslo('2027-01-11T12:00:00+01:00')).text).toBe('All quiet. Next haul at 12:00.')
    expect(ready(oslo('2027-01-12T06:00:00+01:00')).text).toBe('All quiet. Next haul tomorrow at 06:00.')
    expect(ready(oslo('2027-01-15T06:00:00+01:00')).text).toBe('All quiet. Next haul on Fri 15 Jan at 06:00.')
    expect(ready(oslo('2027-01-12T06:00:00+01:00'), 'America/New_York').text).toBe('All quiet. Next haul tomorrow at 00:00, America/New_York time.')
    expect(ready(undefined).text).toBe('All quiet.')
    expect(ready({ ...oslo(null, 'off'), enabled: false }).text).toBe('All quiet. Scheduling is off.')
  })
  it('keeps stopped schedules visible with a way to fix them', () => {
    expect(ready(oslo(null, 'no_upcoming_time'))).toEqual({
      text: 'All quiet, but scheduled hauls are stopped: your schedule has no time in the coming year.',
      actions: [{ label: 'Fix the schedule', to: '/settings#schedule' }],
    })
    expect(ready(oslo(null, 'expression_invalid')).text).toBe("All quiet, but scheduled hauls are stopped: your saved schedule isn't one I understand.")
    expect(ready(oslo(null, 'mystery'))).toEqual({
      text: "All quiet, but scheduled hauls are stopped, and I don't know why.",
      actions: [{ label: 'Open schedule', to: '/settings#schedule' }],
    })
  })
})

describe('Settings zone line', () => {
  it('states the saved or server zone', () => {
    expect(zoneLine(oslo(null), {})).toBe('Times are in Europe/Oslo (UTC+01:00 now).')
    expect(zoneLine({ ...oslo(null), zone: { source: 'saved', name: 'Etc/UTC', utc_offset_seconds: 0 } }, {})).toBe('Times are in UTC.')
    expect(zoneLine(serverUTC(null), {})).toBe("Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save.")
    expect(zoneLine({ ...serverUTC(null), zone: { source: 'server', name: 'Europe/Berlin', utc_offset_seconds: 3600 } }, {})).toBe(
      "Times are in the server's time zone, Europe/Berlin (UTC+01:00 now). YuHaul uses it until you choose a time zone for the schedule and save.",
    )
    expect(zoneLine({ ...serverUTC(null), zone: { source: 'server', name: null, utc_offset_seconds: 0 } }, {})).toBe(
      'Times are in server time (UTC+00:00 now). YuHaul uses it until you choose a time zone for the schedule and save.',
    )
    expect(zoneLine({ ...oslo(null, 'zone_unavailable'), zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: null } }, {})).toBe(
      "Times are in Europe/Oslo, which this YuHaul server can't load.",
    )
    expect(zoneLine(undefined, {})).toBe("The schedule's time zone is unavailable. Reload Settings.")
  })
  it('adds the ticked zone and the @every note', () => {
    expect(zoneLine(serverUTC(null), { ticked: { name: 'Europe/Oslo', offset: 3600 } })).toBe(
      "Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save. After you save, the schedule's times of day will be Europe/Oslo time (UTC+01:00 now).",
    )
    expect(zoneLine(oslo(null), { every: true })).toBe(
      "Times are in Europe/Oslo (UTC+01:00 now). This schedule repeats at a fixed interval, so the time zone doesn't change when it runs.",
    )
  })
})

describe('Settings next haul line', () => {
  const opts = (viewer: string | undefined, dirty = false) => ({
    viewerZone: viewer ? { iana: viewer } : { local: true as const },
    viewerName: viewer,
    locale: L,
    dirty,
  })
  it('shows the schedule zone and, when its clock differs, the browser zone', () => {
    expect(richText(nextHaulLine(serverUTC('2027-01-12T06:00:00Z'), now, opts('UTC'))!)).toBe('Next haul: tomorrow at 06:00 (UTC).')
    expect(richText(nextHaulLine(serverUTC('2027-01-12T06:00:00Z'), now, opts('Europe/Oslo'))!)).toBe(
      "Next haul: tomorrow at 06:00 (UTC). In this browser's time zone, Europe/Oslo, that is tomorrow at 07:00.",
    )
    expect(richText(nextHaulLine(oslo('2027-01-11T12:00:00+01:00'), now, opts('Europe/Oslo', true))!)).toBe(
      'Next haul: today at 12:00 (Europe/Oslo). This is for the saved schedule. It changes when you save.',
    )
  })
  it('says why no haul is scheduled', () => {
    expect(richText(nextHaulLine({ ...oslo(null, 'off'), enabled: false }, now, opts('Europe/Oslo'))!)).toBe('Scheduling is off. No haul is scheduled.')
    expect(richText(nextHaulLine(oslo(null, 'zone_unavailable'), now, opts('Europe/Oslo'))!)).toBe("No haul is scheduled while the time zone can't be loaded.")
    expect(richText(nextHaulLine(oslo(null, 'no_upcoming_time'), now, opts('Europe/Oslo'))!)).toBe(
      "No haul is scheduled: this schedule doesn't match any date and time in the next 12 months.",
    )
    expect(richText(nextHaulLine(oslo(null, 'expression_invalid'), now, opts('Europe/Oslo'))!)).toBe("No haul is scheduled: the saved schedule isn't valid.")
    expect(richText(nextHaulLine(oslo(null, 'odd'), now, opts('Europe/Oslo'))!)).toBe('No haul is scheduled. The reason is unknown.')
    expect(nextHaulLine(oslo(null), now, opts('Europe/Oslo'))).toBeNull()
  })
  it('carries the instant in a time element', () => {
    const parts = nextHaulLine(oslo('2027-01-11T12:00:00+01:00'), now, opts('Europe/Oslo'))!
    expect(parts).toContainEqual({ dateTime: '2027-01-11T12:00:00+01:00', text: 'today at 12:00' })
  })
})

describe('browser zone control (AC7.1, DD-29)', () => {
  const check = (zone: string, recognised: boolean, equivalent: boolean | null = false) => ({
    zone,
    recognised,
    utc_offset_seconds: recognised ? 0 : null,
    equivalent_to_schedule_zone: recognised ? equivalent : null,
  })
  it('offers the checkbox only for a recognised zone that keeps different time', () => {
    expect(zoneControl(oslo(null), 'America/New_York', check('America/New_York', true, false))).toEqual({ kind: 'checkbox', zone: 'America/New_York' })
    expect(zoneControl(oslo(null), 'Europe/Berlin', check('Europe/Berlin', true, true))).toEqual({ kind: 'equivalent', zone: 'Europe/Berlin', saved: 'Europe/Oslo' })
    expect(zoneControl(oslo(null), 'Europe/Oslo', check('Europe/Oslo', true, true))).toEqual({ kind: 'none' })
    expect(zoneControl(serverUTC(null), 'UTC', check('UTC', true, true))).toEqual({ kind: 'checkbox', zone: 'UTC' })
    expect(zoneControl(oslo(null, 'zone_unavailable'), 'Europe/Paris', check('Europe/Paris', true, null))).toEqual({ kind: 'checkbox', zone: 'Europe/Paris' })
    expect(zoneControl(oslo(null), undefined, undefined)).toEqual({ kind: 'no-zone' })
    expect(zoneControl(oslo(null), 'Mars/Olympus', check('Mars/Olympus', false))).toEqual({ kind: 'unrecognised', zone: 'Mars/Olympus' })
    expect(zoneControl(oslo(null), 'America/New_York', undefined)).toEqual({ kind: 'none' })
  })
})

describe('stopped warning and save messages', () => {
  it('words the warning block by state and what this browser can do', () => {
    const w = stoppedWarning(oslo(null, 'zone_unavailable'), { kind: 'checkbox', zone: 'America/New_York' }, 'America/New_York')!
    expect(w.lead).toBe('Scheduled hauls are stopped.')
    expect(w.rest).toBe("This YuHaul server can't load the schedule's time zone, Europe/Oslo, so no scheduled haul starts. Haul Now still works. To start them again, tick Use this browser's time zone (America/New_York) below and save. Hauls missed while they were stopped aren't made up.")
    expect(stoppedWarning(oslo(null, 'zone_unavailable'), { kind: 'none' }, 'Europe/Oslo')!.rest).toContain('This browser is set to that same time zone, so it can\'t fix this.')
    expect(stoppedWarning(oslo(null, 'zone_unavailable'), { kind: 'no-zone' }, undefined)!.rest).toContain("This browser's time zone can't be used either.")
    expect(stoppedWarning(oslo(null, 'no_upcoming_time'), { kind: 'none' }, 'Europe/Oslo', '0 0 31 2 *')!.rest).toBe(
      "This schedule doesn't match any date and time in the next 12 months, so it never comes round. Check the day of month, month and day of week, then save. For example, 0 6 * * * is 06:00 every day.",
    )
    expect(stoppedWarning(oslo(null, 'expression_invalid'), { kind: 'none' }, 'Europe/Oslo', 'nope')!.rest).toBe(
      'The saved schedule, "nope", isn\'t one YuHaul understands. Enter a valid schedule, such as 0 6 * * * for 06:00 every day, and save.',
    )
    expect(stoppedWarning(oslo(null), { kind: 'none' }, 'Europe/Oslo')).toBeNull()
    expect(stoppedWarning({ ...oslo(null, 'off'), enabled: false }, { kind: 'none' }, 'Europe/Oslo')).toBeNull()
  })
  it('says what the save did', () => {
    const before = serverUTC('2027-01-12T06:00:00Z')
    expect(saveSuccessMessage(before, oslo('2027-01-11T12:00:00+01:00'), now, L)).toEqual({
      alert: false,
      text: 'Saved. Times are now in Europe/Oslo. The next haul is today at 12:00.',
    })
    expect(saveSuccessMessage(oslo(null, 'zone_unavailable'), { ...oslo('2027-01-11T12:00:00+01:00'), zone: { source: 'saved', name: 'Europe/Paris', utc_offset_seconds: 3600 } }, now, L).text).toBe(
      'Saved. Times are now in Europe/Paris. Scheduled hauls start again; the next is today at 12:00.',
    )
    expect(saveSuccessMessage(oslo(null, 'no_upcoming_time'), oslo('2027-01-12T06:00:00+01:00'), now, L).text).toBe('Saved. The next haul is tomorrow at 06:00.')
    expect(saveSuccessMessage(oslo('2027-01-12T06:00:00+01:00'), { ...oslo(null, 'off'), enabled: false }, now, L).text).toBe('Saved. Scheduling is off.')
    expect(saveSuccessMessage(oslo(null, 'zone_unavailable'), oslo(null, 'zone_unavailable'), now, L)).toEqual({
      alert: true,
      text: "Saved, but scheduled hauls are still stopped: this server can't load Europe/Oslo.",
    })
    expect(saveSuccessMessage(oslo('2027-01-12T06:00:00+01:00'), oslo(null, 'no_upcoming_time'), now, L)).toEqual({
      alert: true,
      text: "Saved, but scheduled hauls are stopped: this schedule doesn't match any time in the next 12 months.",
    })
  })
  it('labels the schedule zone', () => {
    expect(scheduleZoneLabel(oslo(null))).toBe('Europe/Oslo')
    expect(scheduleZoneLabel({ ...serverUTC(null), zone: { source: 'server', name: null, utc_offset_seconds: 0 } })).toBe('server time')
  })
})

describe('zonePlace (§9.1 "The phone fold", rule 3)', () => {
  it.each([
    ['America/New_York', 'New York'],
    ['Europe/Oslo', 'Oslo'],
    ['America/Argentina/Buenos_Aires', 'Buenos Aires'],
    ['Etc/UTC', 'UTC'],
    ['Etc/GMT+2', 'GMT+2'],
    ['UTC', 'UTC'],
  ])('%s → %s', (zone, place) => expect(zonePlace(zone)).toBe(place))
})
