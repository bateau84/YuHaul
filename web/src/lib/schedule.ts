// The schedule's time zone and next haul, in words (BR-016 AC6–AC7.8; admin
// design "Settings → Schedule and Its Time Zone"; Depot Board design §6.3 and
// §9.1). The server reports the facts (ARS-025 §2); this module only words
// them, so the Board, Yu and Settings say the same thing.
import { formatClock } from '../yu/prefs'

export interface ScheduleZone {
  source: 'saved' | 'server'
  name: string | null
  utc_offset_seconds: number | null
}

export interface ScheduleStatus {
  // Absent from a server older than ARS-025's state field.
  state?: string
  enabled: boolean
  next_run_at: string | null
  zone: ScheduleZone
}

export interface ZoneCheck {
  zone: string
  recognised: boolean
  utc_offset_seconds: number | null
  equivalent_to_schedule_zone: boolean | null
}

// A zone to write times in: an IANA name, a fixed UTC offset (unnamed server
// time), or this browser's own local time.
export type ZoneRef = { iana: string } | { offset: number } | { local: true }

// Text with time elements: each time carries its instant.
// A part may read differently at 480 px and narrower (`narrow`), as the
// Board's Next haul line names its zone by place there (§9.1 "The phone fold").
export type RichText = Array<string | { dateTime: string; text: string } | { wide: string; narrow: string }>

const partText = (p: RichText[number], narrow: boolean) => (typeof p === 'string' ? p : 'text' in p ? p.text : narrow ? p.narrow : p.wide)

export function richText(r: RichText): string {
  return r.map((p) => partText(p, false)).join('')
}

/** The line as it reads at 480 px and narrower. */
export function richTextNarrow(r: RichText): string {
  return r.map((p) => partText(p, true)).join('')
}

/** An IANA zone named by its place: "America/New_York" → "New York"; Etc zones keep their short name. */
export function zonePlace(zone: string): string {
  if (zone.startsWith('Etc/')) return zone.slice(4)
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
}

const KNOWN_STATES = new Set(['on', 'off', 'zone_unavailable', 'no_upcoming_time', 'expression_invalid'])
const STOPPED_STATES = new Set(['zone_unavailable', 'no_upcoming_time', 'expression_invalid'])

// The state, or for a server without one, what enabled and next_run_at say.
function stateOf(s: ScheduleStatus): string {
  if (s.state !== undefined) return s.state
  if (!s.enabled) return 'off'
  return 'on'
}

// True when scheduled hauls are not starting (any state but on and off).
export function isStopped(s: ScheduleStatus | undefined): boolean {
  if (!s || s.state === undefined) return false
  return s.state !== 'on' && s.state !== 'off'
}

// Scheduling is on and the saved zone can't be loaded: a Needs you reason.
export function scheduleNeedsYou(s: ScheduleStatus | undefined | null): boolean {
  return !!s && s.enabled && s.state === 'zone_unavailable'
}

/** Times for the viewer: in the zone the browser reports, else local time. */
export function viewerOptions(locale?: string): ViewerOptions {
  const name = browserZone()
  return { viewerZone: name ? { iana: name } : { local: true }, viewerName: name, locale }
}

/** This browser's IANA zone, or undefined when it reports none. */
export function browserZone(): string | undefined {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone
    return z ? z : undefined
  } catch {
    return undefined
  }
}

export function isUTCName(name: string | null | undefined): boolean {
  return name === 'UTC' || name === 'Etc/UTC'
}

export function offsetText(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+'
  const abs = Math.abs(seconds)
  const h = String(Math.floor(abs / 3600)).padStart(2, '0')
  const m = String(Math.floor((abs % 3600) / 60)).padStart(2, '0')
  return `UTC${sign}${h}:${m}`
}

// The offset written in an RFC 3339 string ("Z" is zero).
export function offsetOf(iso: string): number | undefined {
  const m = /(Z|([+-])(\d{2}):(\d{2}))$/.exec(iso)
  if (!m) return undefined
  if (m[1] === 'Z') return 0
  const s = Number(m[3]) * 3600 + Number(m[4]) * 60
  return m[2] === '-' ? -s : s
}

/** The UTC offset of an IANA zone at an instant, computed in the browser. */
export function zoneOffsetAt(zone: string, at: Date): number | undefined {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value
    if (!part) return undefined
    if (part === 'GMT') return 0
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part)
    if (!m) return undefined
    const s = Number(m[2]) * 3600 + Number(m[3] ?? 0) * 60
    return m[1] === '-' ? -s : s
  } catch {
    return undefined
  }
}

function viewerOffsetAt(zone: ZoneRef, at: Date): number | undefined {
  if ('iana' in zone) return zoneOffsetAt(zone.iana, at)
  if ('offset' in zone) return zone.offset
  return -at.getTimezoneOffset() * 60
}

// The instant shifted so its UTC fields show the zone's wall clock, and the
// time-zone option to format it with.
function inZone(d: Date, zone: ZoneRef): { date: Date; timeZone?: string } {
  if ('iana' in zone) return { date: d, timeZone: zone.iana }
  if ('offset' in zone) return { date: new Date(d.getTime() + zone.offset * 1000), timeZone: 'UTC' }
  return { date: d }
}

function civilDate(d: Date, zone: ZoneRef): string {
  // Calendar arithmetic needs ISO dates. Some Intl hosts format en-CA with slashes.
  const z = inZone(d, zone)
  if (isUTCName(z.timeZone)) return z.date.toISOString().slice(0, 10)
  const parts = new Intl.DateTimeFormat('en', { timeZone: z.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(z.date)
  const part = (type: 'year' | 'month' | 'day') => parts.find(p => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function nextCivilDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

export type DayWord = 'today' | 'tomorrow' | 'other'

function dayParts(instant: Date, zone: ZoneRef, now: Date, locale?: string): { word: DayWord; date: string; clock: string } {
  const z = inZone(instant, zone)
  const clock = formatClock(z.date, { hour: '2-digit', minute: '2-digit', timeZone: z.timeZone }, undefined, locale ? [locale] : [])
  const day = civilDate(instant, zone)
  const today = civilDate(now, zone)
  const word: DayWord = day === today ? 'today' : day === nextCivilDate(today) ? 'tomorrow' : 'other'
  const sameYear = day.slice(0, 4) === today.slice(0, 4)
  const date = z.date
    .toLocaleDateString(locale ? [locale] : [], { weekday: 'short', day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric', timeZone: z.timeZone })
    .replace(/,/g, '')
  return { word, date, clock }
}

/** "today at 06:00", "tomorrow at 06:00" or "Fri 19 Dec at 06:00", in zone. */
export function dayAt(instant: Date, zone: ZoneRef, now: Date, locale?: string): string {
  const p = dayParts(instant, zone, now, locale)
  return `${p.word === 'other' ? p.date : p.word} at ${p.clock}`
}

/** The schedule zone as named on screen. */
export function scheduleZoneLabel(s: ScheduleStatus): string {
  const n = s.zone.name
  if (n === null) return 'server time'
  return isUTCName(n) ? 'UTC' : n
}

function scheduleZoneRef(s: ScheduleStatus): ZoneRef {
  if (s.zone.name !== null) return { iana: s.zone.name }
  return { offset: offsetOf(s.next_run_at ?? '') ?? s.zone.utc_offset_seconds ?? 0 }
}

export interface ViewerOptions {
  viewerZone: ZoneRef
  // The browser's IANA name, when it reports one.
  viewerName?: string
  locale?: string
}

function nextInstant(s: ScheduleStatus): { iso: string; at: Date } | null {
  if (!s.next_run_at) return null
  const at = new Date(s.next_run_at)
  return Number.isNaN(at.getTime()) ? null : { iso: s.next_run_at, at }
}

// Whether the viewer's clock shows a different time from the schedule zone's
// at the instant (their offsets differ then).
function viewerClockDiffers(iso: string, at: Date, viewer: ZoneRef): boolean {
  const scheduled = offsetOf(iso)
  const shown = viewerOffsetAt(viewer, at)
  return scheduled !== undefined && shown !== undefined && scheduled !== shown
}

export interface BoardLine {
  content: RichText
  warn: boolean
}

/** The Board's line under the header (§9.1); null when nothing is known. */
export function boardNextHaul(s: ScheduleStatus | undefined | null, now: Date, o: ViewerOptions): BoardLine | null {
  if (!s) return null
  const state = stateOf(s)
  const warn = (text: string): BoardLine => ({ content: [`▲ Scheduled hauls stopped: ${text}`], warn: true })
  switch (state) {
    case 'off':
      return { content: ['Scheduling is off.'], warn: false }
    case 'zone_unavailable':
      return warn("the time zone can't be loaded")
    case 'no_upcoming_time':
      return warn('no time in the coming year')
    case 'expression_invalid':
      return warn("the saved schedule isn't valid")
    case 'on': {
      const next = nextInstant(s)
      if (!next) return null
      const content: RichText = ['Next haul ', { dateTime: next.iso, text: dayAt(next.at, o.viewerZone, now, o.locale) }]
      if (viewerClockDiffers(next.iso, next.at, o.viewerZone)) {
        content.push(o.viewerName ? { wide: ` · ${o.viewerName} time`, narrow: ` · ${zonePlace(o.viewerName)} time` } : ' · local time')
      }
      return { content, warn: false }
    }
    default:
      return warn('reason unknown')
  }
}

export interface ReadyBubble {
  text: string
  actions?: Array<{ label: string; to: string }>
}

const FIX = { label: 'Fix the schedule', to: '/settings#schedule' }

/** Yu's Ready bubble (§6.3). */
export function readyText(s: ScheduleStatus | undefined | null, now: Date, o: ViewerOptions, allQuiet = true): ReadyBubble {
  const quiet = allQuiet ? 'All quiet.' : ''
  const warning = allQuiet ? 'All quiet, but scheduled hauls are stopped' : 'Scheduled hauls are stopped'
  if (!s) return { text: quiet }
  switch (stateOf(s)) {
    case 'off':
      return { text: `${quiet ? `${quiet} ` : ''}Scheduling is off.` }
    case 'no_upcoming_time':
      return { text: `${warning}: your schedule has no time in the coming year.`, actions: [FIX] }
    case 'expression_invalid':
      return { text: `${warning}: your saved schedule isn't one I understand.`, actions: [FIX] }
    case 'zone_unavailable':
      // Needs you leads with its own bubble; a calm mood still says so.
      return { text: `${warning}: this server can't load their time zone.`, actions: [FIX] }
    case 'on': {
      const next = nextInstant(s)
      if (!next) return { text: quiet }
      const p = dayParts(next.at, o.viewerZone, now, o.locale)
      const when = p.word === 'today' ? `at ${p.clock}` : p.word === 'tomorrow' ? `tomorrow at ${p.clock}` : `on ${p.date} at ${p.clock}`
      const zone = viewerClockDiffers(next.iso, next.at, o.viewerZone) ? `, ${o.viewerName ?? 'local'} time` : ''
      return { text: `${quiet ? `${quiet} ` : ''}Next haul ${when}${zone}.` }
    }
    default:
      return { text: `${warning}, and I don't know why.`, actions: [{ label: 'Open schedule', to: '/settings#schedule' }] }
  }
}

/** Needs you (schedule), §6.3. */
export function scheduleNeedsYouText(s: ScheduleStatus): string {
  return `I can't start scheduled hauls: this server can't load their time zone, ${scheduleZoneLabel(s)}.`
}

const UNTIL = 'YuHaul uses it until you choose a time zone for the schedule and save.'

/** Settings' zone line, from the saved state. */
export function zoneLine(s: ScheduleStatus | undefined, o: { ticked?: { name: string; offset?: number }; every?: boolean }): string {
  if (!s) return "The schedule's time zone is unavailable. Reload Settings."
  const { source, name, utc_offset_seconds: off } = s.zone
  const now = off === null ? '' : ` (${offsetText(off)} now)`
  let line: string
  if (source === 'saved') {
    if (off === null) line = `Times are in ${name}, which this YuHaul server can't load.`
    else line = isUTCName(name) ? 'Times are in UTC.' : `Times are in ${name}${now}.`
  } else if (name === null) {
    line = `Times are in server time${now}. ${UNTIL}`
  } else if (isUTCName(name)) {
    line = `Times are in the server's time zone (UTC). ${UNTIL}`
  } else {
    line = `Times are in the server's time zone, ${name}${now}. ${UNTIL}`
  }
  if (o.ticked) {
    const t = o.ticked
    const tOff = isUTCName(t.name) || t.offset === undefined ? '' : ` (${offsetText(t.offset)} now)`
    line += ` After you save, the schedule's times of day will be ${isUTCName(t.name) ? 'UTC' : t.name} time${tOff}.`
  }
  if (o.every) line += " This schedule repeats at a fixed interval, so the time zone doesn't change when it runs."
  return line
}

/** Settings' next haul line; null when scheduling is on but no time is reported. */
export function nextHaulLine(s: ScheduleStatus, now: Date, o: ViewerOptions & { dirty?: boolean }): RichText | null {
  let out: RichText | null
  switch (stateOf(s)) {
    case 'off':
      out = ['Scheduling is off. No haul is scheduled.']
      break
    case 'zone_unavailable':
      out = ["No haul is scheduled while the time zone can't be loaded."]
      break
    case 'no_upcoming_time':
      out = ["No haul is scheduled: this schedule doesn't match any date and time in the next 12 months."]
      break
    case 'expression_invalid':
      out = ["No haul is scheduled: the saved schedule isn't valid."]
      break
    case 'on': {
      const next = nextInstant(s)
      if (!next) {
        out = null
        break
      }
      out = ['Next haul: ', { dateTime: next.iso, text: dayAt(next.at, scheduleZoneRef(s), now, o.locale) }, ` (${scheduleZoneLabel(s)}).`]
      if (viewerClockDiffers(next.iso, next.at, o.viewerZone)) {
        const where = o.viewerName ? `In this browser's time zone, ${o.viewerName}, that is ` : "In this browser's local time, that is "
        out.push(` ${where}`, { dateTime: next.iso, text: dayAt(next.at, o.viewerZone, now, o.locale) }, '.')
      }
      break
    }
    default:
      out = ['No haul is scheduled. The reason is unknown.']
  }
  if (out && o.dirty) out.push(' This is for the saved schedule. It changes when you save.')
  return out
}

export type ZoneControl =
  | { kind: 'checkbox'; zone: string }
  | { kind: 'equivalent'; zone: string; saved: string }
  | { kind: 'none' }
  | { kind: 'no-zone' }
  | { kind: 'unrecognised'; zone: string }

/**
 * Whether Settings offers "Use this browser's time zone" (AC7.1, DD-29). The
 * checkbox waits for the zone check, so an unrecognised zone is never offered.
 */
export function zoneControl(s: ScheduleStatus | undefined, browser: string | undefined, check: ZoneCheck | undefined): ZoneControl {
  if (!s) return { kind: 'none' }
  if (browser === undefined) return { kind: 'no-zone' }
  const saved = s.zone.source === 'saved'
  if (saved && s.zone.name === browser) return { kind: 'none' }
  if (!check || check.zone !== browser) return { kind: 'none' }
  if (!check.recognised) return { kind: 'unrecognised', zone: browser.slice(0, 64) }
  if (saved && check.equivalent_to_schedule_zone === true) return { kind: 'equivalent', zone: browser, saved: scheduleZoneLabel(s) }
  return { kind: 'checkbox', zone: browser }
}

export interface Warning {
  lead: string
  rest: string
}

/** The warning block shown while scheduled hauls can't start. */
export function stoppedWarning(s: ScheduleStatus | undefined, control: ZoneControl, browser: string | undefined, expression = ''): Warning | null {
  if (!isStopped(s) || !s) return null
  const lead = 'Scheduled hauls are stopped.'
  const zone = scheduleZoneLabel(s)
  switch (s.state) {
    case 'zone_unavailable': {
      let recovery: string
      if (control.kind === 'checkbox') {
        recovery = `To start them again, tick Use this browser's time zone (${control.zone}) below and save. Hauls missed while they were stopped aren't made up.`
      } else if (browser !== undefined && browser === s.zone.name) {
        recovery = `This browser is set to that same time zone, so it can't fix this. Open Settings in a browser set to another time zone and use its zone, or run a YuHaul version that can load ${zone}, such as the one that saved it.`
      } else {
        recovery = `This browser's time zone can't be used either. Open Settings in a browser set to a time zone YuHaul recognises, or run a YuHaul version that can load ${zone}.`
      }
      return { lead, rest: `This YuHaul server can't load the schedule's time zone, ${zone}, so no scheduled haul starts. Haul Now still works. ${recovery}` }
    }
    case 'no_upcoming_time':
      return {
        lead,
        rest: "This schedule doesn't match any date and time in the next 12 months, so it never comes round. Check the day of month, month and day of week, then save. For example, 0 6 * * * is 06:00 every day.",
      }
    case 'expression_invalid':
      return { lead, rest: `The saved schedule, "${expression}", isn't one YuHaul understands. Enter a valid schedule, such as 0 6 * * * for 06:00 every day, and save.` }
    default:
      return { lead, rest: "The reason is unknown: YuHaul reported one this page doesn't recognise. Reload the page; if this stays, YuHaul's log says why." }
  }
}

export interface SaveMessage {
  text: string
  // "Saved, but …" must be noticed: an alert, not a polite status.
  alert: boolean
}

/** The message after a successful save, from the states before and after. */
export function saveSuccessMessage(before: ScheduleStatus | undefined, after: ScheduleStatus, now: Date, locale?: string): SaveMessage {
  const state = stateOf(after)
  if (state === 'zone_unavailable') {
    return { alert: true, text: `Saved, but scheduled hauls are still stopped: this server can't load ${scheduleZoneLabel(after)}.` }
  }
  if (state === 'no_upcoming_time') {
    return { alert: true, text: "Saved, but scheduled hauls are stopped: this schedule doesn't match any time in the next 12 months." }
  }
  if (state === 'off') return { alert: false, text: 'Saved. Scheduling is off.' }
  if (!KNOWN_STATES.has(state)) return { alert: true, text: 'Saved, but scheduled hauls are stopped. The reason is unknown.' }
  const zoneChanged = !before || before.zone.source !== after.zone.source || before.zone.name !== after.zone.name
  const wasStopped = isStopped(before)
  let text = 'Saved.'
  if (zoneChanged && after.zone.source === 'saved') text += ` Times are now in ${scheduleZoneLabel(after)}.`
  const next = nextInstant(after)
  if (next) {
    const when = dayAt(next.at, scheduleZoneRef(after), now, locale)
    text += wasStopped && zoneChanged ? ` Scheduled hauls start again; the next is ${when}.` : ` The next haul is ${when}.`
  }
  return { alert: false, text }
}

export function isStoppedState(state: string | undefined): boolean {
  return state !== undefined && (STOPPED_STATES.has(state) || !KNOWN_STATES.has(state))
}
