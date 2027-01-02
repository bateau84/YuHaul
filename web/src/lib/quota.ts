// Insights · Quota (Depot Board design §9.7): names, sentences and rules the
// page shows over GET /api/analytics/quota (ARS-026). The server groups the
// ledger; this module only words and formats what it sent. Times are shown in
// the viewer's zone (or the zone a test passes).
import { isStoppedState } from './schedule'
import { formatClock } from '../yu/prefs'
import type { QuotaActivity, QuotaDay, QuotaDaySummary, QuotaForecast, QuotaInsights, QuotaOperation, QuotaSpender } from '../api/analytics'

export interface QuotaFormat {
  locale?: string
  timeZone?: string
}

const locales = (f: QuotaFormat) => (f.locale ? [f.locale] : [])

export function num(n: number, f: QuotaFormat = {}): string {
  return n.toLocaleString(f.locale ?? 'en-US')
}

/** "09:00" in the viewer's zone. */
export function clock(iso: string, f: QuotaFormat = {}): string {
  return formatClock(new Date(iso), { hour: '2-digit', minute: '2-digit', timeZone: f.timeZone }, undefined, locales(f))
}

function civilDate(at: Date, f: QuotaFormat): string {
  const p = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: f.timeZone }).format(at)
  return p
}

function dateWords(at: Date, f: QuotaFormat, timeZone = f.timeZone): string {
  return at.toLocaleDateString(locales(f), { weekday: 'short', day: 'numeric', month: 'short', timeZone }).replace(/,/g, '')
}

/** A quota day's name from its label: "Fri 11 Dec". */
export function dayName(date: string, f: QuotaFormat = {}): string {
  const [y, m, d] = date.split('-').map(Number)
  return dateWords(new Date(Date.UTC(y, m - 1, d, 12)), f, 'UTC')
}

/**
 * A day button's two lines, the weekday and the day number, from their own
 * Intl parts: month-first locales put the month between them ("Tue, Dec 8").
 */
export function dayButtonParts(date: string, f: QuotaFormat = {}): { weekday: string; day: string } {
  const [y, m, d] = date.split('-').map(Number)
  const parts = new Intl.DateTimeFormat(locales(f), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(y, m - 1, d, 12)))
  return {
    weekday: parts.find((p) => p.type === 'weekday')?.value ?? '',
    day: parts.find((p) => p.type === 'day')?.value ?? String(d),
  }
}

/** "1 call", "2 calls", "1,000 units". */
export function countText(n: number, noun: string, f: QuotaFormat = {}): string {
  return `${num(n, f)} ${n === 1 ? noun : `${noun}s`}`
}

/** "18:00", "18:00 tomorrow" or "Sat 12 Dec 18:00" relative to now. */
export function whenText(iso: string, now: Date, f: QuotaFormat = {}): string {
  const at = new Date(iso)
  const day = civilDate(at, f)
  const today = civilDate(now, f)
  const tomorrow = civilDate(new Date(now.getTime() + 24 * 3600_000), f)
  const c = clock(iso, f)
  if (day === today) return c
  if (day === tomorrow) return `${c} tomorrow`
  return `${dateWords(at, f)} ${c}`
}

/** "today", "tomorrow" or "Sat 12 Dec" for the reset tile. */
export function dayWord(iso: string, now: Date, f: QuotaFormat = {}): string {
  const at = new Date(iso)
  const day = civilDate(at, f)
  if (day === civilDate(now, f)) return 'today'
  if (day === civilDate(new Date(now.getTime() + 24 * 3600_000), f)) return 'tomorrow'
  return dateWords(at, f)
}

/** "in 17 h 20 min" until iso. */
export function untilText(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - now.getTime()) / 60_000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `in ${h} h ${m} min` : `in ${m} min`
}

// ---- Names ---------------------------------------------------------------

export const activityNames: Record<string, string> = {
  discovery: 'Discovery',
  delivery: 'Delivery',
  playlist_list: 'Playlist list',
  keeper: 'Keeper checks',
  other: 'Other',
}

export const activityDescriptions: Record<string, string> = {
  discovery: 'finding and checking new videos',
  delivery: 'adding videos to route playlists',
  playlist_list: 'loading your playlists when you press Load or Refresh from YouTube',
  keeper: 'reading your keeper playlists',
  other: "calls YuHaul doesn't name",
}

export function activityName(a: string): string {
  return activityNames[a] ?? 'Other'
}

interface CallWords {
  name: string
  plain: string
  noun: [string, string]
}

const calls: Record<string, CallWords> = {
  subscriptions_list: { name: 'Reading your subscriptions', plain: 'Reading your subscriptions', noun: ['read', 'reads'] },
  channels_list: { name: 'Reading channel details', plain: 'Reading channel details', noun: ['read', 'reads'] },
  playlist_items_list: { name: 'Reading channel uploads', plain: 'Reading channel uploads', noun: ['read', 'reads'] },
  videos_list: { name: 'Reading video details', plain: 'Reading video details', noun: ['read', 'reads'] },
  playlist_items_insert: { name: 'Adding a video to a playlist', plain: 'Adding videos to playlists', noun: ['addition', 'additions'] },
  playlists_list: { name: 'Reading your playlist list', plain: 'Reading your playlist list', noun: ['read', 'reads'] },
  search_list: { name: 'Searching YouTube', plain: 'Searching YouTube', noun: ['search', 'searches'] },
  keeper_playlists_list: { name: 'Reading a keeper playlist', plain: 'Reading keeper playlists', noun: ['read', 'reads'] },
  keeper_playlist_items_list: { name: 'Reading a keeper playlist', plain: 'Reading keeper playlists', noun: ['read', 'reads'] },
}

/** A call's name on screen; unknown calls are "Other YouTube call" (the code is shown beside it). */
export function callName(op: string): string {
  return calls[op]?.name ?? 'Other YouTube call'
}

export function isKnownCall(op: string): boolean {
  return op in calls
}

/** Units per call: the documented cost, or recorded units ÷ calls for an unknown call. */
export function unitsPerCall(o: Pick<QuotaOperation, 'operation_type' | 'unit_cost' | 'units' | 'calls'>): number {
  if (isKnownCall(o.operation_type) || o.calls === 0) return o.unit_cost
  return Math.round((o.units / o.calls) * 10) / 10
}

const runNames: Record<string, (id: number) => string> = {
  manual: (id) => `Haul ${id} (manual)`,
  scheduled: (id) => `Haul ${id} (scheduled)`,
  dry_run: (id) => `Test drive ${id}`,
  replay: (id) => `Replay ${id}`,
  backtest: (id) => `Backtest ${id}`,
}

/** Who spent it: "Haul 112 (manual)", or the outside-haul activity. */
export function spenderName(s: QuotaSpender): string {
  if (s.kind === 'haul') {
    const name = s.run_type ? runNames[s.run_type] : undefined
    return name ? name(s.run_id!) : `Haul ${s.run_id}`
  }
  if (s.activity === 'playlist_list') return 'Playlist list loaded (you pressed Load or Refresh from YouTube)'
  if (s.activity === 'keeper') return 'Keeper check'
  return 'Other calls outside hauls'
}

/** "10:12–10:15", one time, or "time not recorded". */
export function spanText(first: string | null, last: string | null, f: QuotaFormat = {}): string {
  if (!first || !last) return 'time not recorded'
  const a = clock(first, f)
  const b = clock(last, f)
  return a === b ? a : `${a}–${b}`
}

/** "Discovery 71 · Delivery 400". */
export function mixText(acts: Array<{ activity: string; units: number }>, f: QuotaFormat = {}): string {
  return acts.map((a) => `${activityName(a.activity)} ${num(a.units, f)}`).join(' · ')
}

/**
 * The "Didn't succeed" cell. Calls without a recorded result are never
 * counted as failed, and "none" is claimed only when every call has a result.
 */
export function didntSucceedText(s: Pick<QuotaSpender, 'failed' | 'not_recorded'>, f: QuotaFormat = {}): string {
  if (s.failed.calls > 0) return `◷ ${num(s.failed.calls, f)} ${s.failed.calls === 1 ? 'call' : 'calls'} · ${num(s.failed.units, f)} units`
  if (s.not_recorded.calls > 0) return 'none known'
  return 'none'
}

// ---- Shares ----------------------------------------------------------------

/** One decimal; under 0.1 % is "<0.1 %". */
export function shareText(part: number, whole: number): string {
  if (whole <= 0 || part <= 0) return '0 %'
  const p = (part / whole) * 100
  if (p < 0.1) return '<0.1 %'
  return `${p.toFixed(1)} %`
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0
}

// ---- Days ------------------------------------------------------------------

/** A day was used up when YouTube refused for quota or it reached today's limit. */
export function usedUp(d: Pick<QuotaDaySummary, 'units' | 'quota_refusals'>, limit: number): boolean {
  return d.quota_refusals > 0 || (limit > 0 && d.units >= limit)
}

/** Bar height: the day's units as a share of today's limit, capped at full. */
export function dayBarShare(units: number, limit: number): number {
  if (units <= 0) return 0
  if (limit <= 0) return 1
  return Math.min(1, units / limit)
}

/** The day button's accessible name (§9.7 "Choosing a day"). */
export function dayButtonName(d: QuotaDaySummary, todayDate: string, yesterdayDate: string, limit: number, f: QuotaFormat = {}): string {
  const name = dayName(d.date, f)
  const prefix = d.date === todayDate ? `Today, ${name}` : d.date === yesterdayDate ? `Yesterday, ${name}` : name
  if (d.units === 0) return `${prefix}: nothing used`
  return `${prefix}: ${num(d.units, f)} units used${usedUp(d, limit) ? ', quota used up' : ''}`
}

/** Valid ?day= values: the listed past days. Today and anything else mean today. */
export function chosenDay(param: string | null, days: QuotaDaySummary[], todayDate: string): string {
  if (!param || param === todayDate) return todayDate
  return days.some((d) => d.date === param) ? param : todayDate
}

/** "09:00 today to 09:00 tomorrow, your time" or "8 Dec 09:00 to 9 Dec 09:00, your time". */
export function dayInterval(day: Pick<QuotaDay, 'starts_at' | 'ends_at' | 'is_today'>, now: Date, f: QuotaFormat = {}): string {
  if (day.is_today) {
    return `${clock(day.starts_at, f)} ${dayWord(day.starts_at, now, f)} to ${clock(day.ends_at, f)} ${dayWord(day.ends_at, now, f)}, your time`
  }
  const short = (iso: string) =>
    `${new Date(iso).toLocaleDateString(locales(f), { day: 'numeric', month: 'short', timeZone: f.timeZone })} ${clock(iso, f)}`
  return `${short(day.starts_at)} to ${short(day.ends_at)}, your time`
}

/** "YouTube's quota day starts at midnight Pacific Time." or the stored schedule. */
export function resetScheduleLine(day: Pick<QuotaDay, 'starts_at' | 'reset_zone'>): string {
  const at = new Date(day.starts_at)
  const local = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: day.reset_zone,
  }).format(at)
  if (day.reset_zone === 'America/Los_Angeles' && local === '00:00') return "YouTube's quota day starts at midnight Pacific Time."
  const c = clock(day.starts_at, { locale: 'en-GB', timeZone: day.reset_zone })
  return `YouTube's quota day starts at ${c} ${day.reset_zone}.`
}

// ---- The fit panel and Yu's bubble ------------------------------------------

export type FitTone = 'ok' | 'warn' | 'muted'

export interface FitText {
  symbol: '✓' | '◷' | '▲' | ''
  tone: FitTone
  first: string | null
  lines: string[]
  // No daily limit: the panel ends with "Set a limit in Settings ›".
  settingsLink?: boolean
}

const holdingBay =
  "If it runs out, videos it has found but can't check or deliver wait in the holding bay. The first haul after the reset picks them up and scans the channels this one didn't reach."
const holdingBayLater =
  "If it runs out, videos it has found but can't check or deliver wait in the holding bay. A later haul picks them up and scans the channels this one didn't reach."

/** {typical}: the median rounded to the nearest 10. */
export function typical(median: number): number {
  return Math.round(median / 10) * 10
}

function resetWords(f: QuotaForecast, fmt: QuotaFormat): { at: string; until: string } {
  if (!f.reset_at) return { at: 'the reset', until: 'the reset' }
  const c = clock(f.reset_at, fmt)
  return { at: `the reset at ${c}`, until: c }
}

/** "Will the next haul fit?" for today (§9.7 "The fit states"). */
export function fitText(f: QuotaForecast, limit: number, now: Date, fmt: QuotaFormat = {}): FitText {
  const reset = resetWords(f, fmt)
  const left = num(f.remaining, fmt)
  const est = f.estimate
  const time = f.next_haul_at ? whenText(f.next_haul_at, now, fmt) : ''
  const n = est ? num(est.hauls, fmt) : ''
  const typ = est ? num(typical(est.median), fmt) : ''
  const min = est ? num(est.min, fmt) : ''
  const max = est ? num(est.max, fmt) : ''

  const startsFull = `It starts at ${time}, after ${reset.at}, with the full ${num(limit, fmt)} units`
  const basedOn = est ? `A haul has needed about ${typ} units, based on your last ${n} hauls that weren't cut short by quota (they used ${min} to ${max}).` : ''

  if (limit <= 0) {
    const without = "Without a limit, YuHaul can't tell how much of YouTube's quota is left."
    return { symbol: '', tone: 'muted', first: 'No daily limit is set.', lines: [est ? `${basedOn} ${without}` : without], settingsLink: true }
  }

  switch (f.state) {
    case 'fits':
      if (!est) break
      return {
        symbol: '✓', tone: 'ok', first: `Yes. The ${time} haul should fit.`,
        lines: [`${basedOn} ${left} are left until ${reset.at}.`],
      }
    case 'tight':
      if (!est) break
      if (f.compared_with === 'limit') {
        return {
          symbol: '◷', tone: 'warn', first: `The ${time} haul may not fit.`,
          lines: [`${startsFull}. A haul has needed about ${typ} units, but the biggest of your last ${n} hauls that weren't cut short by quota needed ${max}.`, holdingBayLater],
        }
      }
      return {
        symbol: '◷', tone: 'warn', first: `The ${time} haul may not fit.`,
        lines: [`A haul has needed about ${typ} units, but the biggest of your last ${n} hauls that weren't cut short by quota needed ${max}, and ${left} are left until ${reset.until}.`, holdingBay],
      }
    case 'not_enough':
      if (!est) break
      if (f.compared_with === 'limit') {
        return {
          symbol: '▲', tone: 'warn', first: `The ${time} haul probably won't fit.`,
          lines: [`${startsFull}, and each of your last ${n} hauls that weren't cut short by quota needed at least ${min}.`, holdingBayLater],
        }
      }
      if (f.remaining === 0) {
        return {
          symbol: '▲', tone: 'warn', first: `The ${time} haul won't get any quota until ${reset.until}.`,
          lines: ["It can't scan channels or check videos before then. The first haul after the reset picks up the videos in the holding bay and scans your channels."],
        }
      }
      return {
        symbol: '▲', tone: 'warn', first: `The ${time} haul probably won't fit.`,
        lines: [`${left} units are left until ${reset.until}, and each of your last ${n} hauls that weren't cut short by quota needed at least ${min}.`, holdingBay],
      }
    case 'after_reset':
      return { symbol: '✓', tone: 'ok', first: 'The next haul is after the reset.', lines: [`${startsFull}.`] }
    case 'no_estimate':
      return {
        symbol: '', tone: 'muted', first: 'Not enough hauls to estimate yet.',
        lines: [`Fewer than 3 of your recent hauls ran without being cut short by quota. ${left} units are left until ${reset.until}.`],
      }
  }
  // scheduling_off, an unknown state, or a state without the estimate it needs.
  let first: string | null = null
  if (f.state === 'scheduling_off') {
    if (f.schedule_state === 'off') first = 'Scheduling is off.'
    else if (isStoppedState(f.schedule_state)) first = 'Scheduled hauls are stopped.'
  }
  const leftLine = `${left} are left until ${reset.until}.`
  return {
    symbol: '', tone: 'muted', first,
    lines: [est ? `A haul you start yourself has needed about ${typ} units. ${leftLine}` : leftLine],
  }
}

/** Yu's page bubble about the current quota day; null when Out of fuel speaks. */
export function quotaBubble(f: QuotaForecast | null, remaining: number, limit: number, now: Date, fmt: QuotaFormat = {}, used = 0): string | null {
  if (limit <= 0) return `${num(used, fmt)} units used today. No daily limit is set, so I can't tell how much quota is left.`
  if (remaining === 0) return null
  const until = f?.reset_at ? clock(f.reset_at, fmt) : 'the reset'
  const left = num(remaining, fmt)
  if (!f) return `${left} units of today's quota left until ${until}.`
  const time = f.next_haul_at ? whenText(f.next_haul_at, now, fmt) : ''
  switch (f.state) {
    case 'fits':
    case 'after_reset':
      return f.estimate && f.next_haul_at
        ? `Plenty of quota left: ${left} units until ${until}. The ${time} haul usually needs about ${num(typical(f.estimate.median), fmt)}.`
        : `Plenty of quota left: ${left} units until ${until}.`
    case 'tight':
      if (f.compared_with === 'limit') break
      return `Quota is getting low: ${left} units left until ${until}. The ${time} haul may not fit.`
    case 'not_enough':
      if (f.compared_with === 'limit') break
      return `I'm nearly out of quota: ${left} units left until ${until}.`
  }
  if (f.next_haul_after_reset) {
    return `Plenty of quota left: ${left} units until ${until}.`
  }
  return `${left} units of today's quota left until ${until}.`
}

/** The past-day line that replaces the fit panel. */
export function pastDayText(day: QuotaDay, limit: number, f: QuotaFormat = {}): string[] {
  const name = dayName(day.date, f)
  const refusal = day.first_quota_refusal
  if (refusal || (limit > 0 && day.units >= limit)) {
    if (!refusal) return [`${name}: the quota was used up.`]
    const c = clock(refusal.at, f)
    return [
      `${name}: the quota was used up at ${c}.`,
      `YouTube refused the first call at ${c}, ${refusal.run_id !== null ? `during haul ${refusal.run_id}` : 'outside a haul'}.`,
    ]
  }
  return [`${name}: ${num(day.units, f)} units used.`]
}

// ---- Hour chart -------------------------------------------------------------

/** The y-axis top: the busiest hour rounded up to 1, 2 or 5 × 10ⁿ. */
export function niceCeil(n: number): number {
  if (n <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(n))
  for (const m of [1, 2, 5, 10]) if (m * p >= n) return m * p
  return 10 * p
}

export function hourUnits(h: QuotaDay['hours'][number]): number {
  return h.activities.reduce((s, a) => s + a.units, 0)
}

/** The chart's text alternative (§9.7 Accessibility, 1.1.1). */
export function hourSummary(day: QuotaDay, f: QuotaFormat = {}): string {
  const when = day.is_today ? 'today so far' : `on ${dayName(day.date, f)}`
  const busy = day.hours.map((h) => ({ at: h.starts_at, units: hourUnits(h) })).filter((h) => h.units > 0)
  if (busy.length === 0) return `Units by hour ${when}: nothing.`
  if (busy.length > 8) {
    const top = busy.reduce((a, b) => (b.units > a.units ? b : a))
    return `Units by hour ${when}: ${busy.length} hours had spending; the busiest was ${clock(top.at, f)} with ${num(top.units, f)} units. Who spent it lists every haul and activity.`
  }
  return `Units by hour ${when}: ${busy.map((h) => `${clock(h.at, f)} ${num(h.units, f)}`).join(', ')}; nothing in the other hours.`
}

// ---- Lead sentences ---------------------------------------------------------

function dayPossessive(day: QuotaDay, f: QuotaFormat): string {
  return day.is_today ? "today's" : `${dayName(day.date, f)}'s`
}

/** "Where it went" lead sentence. */
export function whereLead(day: QuotaDay, f: QuotaFormat = {}): string {
  if (day.units <= 0) return day.is_today ? 'Nothing has used quota today.' : `Nothing used quota on ${dayName(day.date, f)}.`
  const top = day.operations[0]
  if (top && top.units * 2 >= day.units) {
    const w = calls[top.operation_type]
    const plain = w?.plain ?? 'Other YouTube calls'
    const noun = w ? w.noun[top.calls === 1 ? 0 : 1] : top.calls === 1 ? 'call' : 'calls'
    const cost = unitsPerCall(top)
    let s = `${plain} ${cost === 1 ? 'costs 1 unit' : `costs ${num(cost, f)} units`} each, so ${dayPossessive(day, f)} ${num(top.calls, f)} ${noun} used ${pct(top.units, day.units)} % of what was spent.`
    const rest = day.operations.slice(1)
    if (rest.length > 0 && rest.every((o) => o.unit_cost === 1 && isKnownCall(o.operation_type))) s += ' Everything else costs 1 unit a call.'
    return s
  }
  const acts = day.activities.filter((a) => a.units > 0)
  const best = acts.reduce<QuotaActivity | null>((a, b) => (a === null || b.units > a.units ? b : a), null)
  if (!best) return ''
  return `Most of ${dayPossessive(day, f)} quota went on ${activityName(best.activity)}: ${num(best.units, f)} units (${pct(best.units, day.units)} %).`
}

export const failureOrder = ['transient', 'permanent', 'quota', 'auth'] as const

export const failureNames: Record<(typeof failureOrder)[number], { symbol: '◷' | '▲'; text: string }> = {
  transient: { symbol: '◷', text: "YouTube couldn't answer at the time" },
  permanent: { symbol: '▲', text: 'YouTube refused it for good' },
  quota: { symbol: '◷', text: 'Refused because the quota was used up (counted as 1 unit each)' },
  auth: { symbol: '▲', text: 'Refused because of account access' },
}

/** Failed totals: quota, transient, auth and permanent only (never not_recorded). */
export function failedTotals(day: QuotaDay): { units: number; calls: number } {
  return day.outcomes
    .filter((o) => (failureOrder as readonly string[]).includes(o.outcome))
    .reduce((s, o) => ({ units: s.units + o.units, calls: s.calls + o.calls }), { units: 0, calls: 0 })
}

/** Calls counted without a recorded result: their units and their calls. */
export function notRecordedTotals(day: QuotaDay): { units: number; calls: number } {
  const o = day.outcomes.find((x) => x.outcome === 'not_recorded')
  return { units: o?.units ?? 0, calls: o?.calls ?? 0 }
}

/** The calls a result group covers, each named once (merged across HTTP statuses). */
export function callsCovered(o: QuotaDay['outcomes'][number]): Array<{ name: string; calls: number; units: number }> {
  const out = new Map<string, { name: string; calls: number; units: number }>()
  for (const op of o.operations) {
    const name = isKnownCall(op.operation_type) ? callName(op.operation_type) : `${callName(op.operation_type)} ${op.operation_type}`
    const v = out.get(name) ?? { name, calls: 0, units: 0 }
    v.calls += op.calls
    v.units += op.units
    out.set(name, v)
  }
  return [...out.values()]
}

export function notRecordedUnits(day: QuotaDay): number {
  return day.outcomes.find((o) => o.outcome === 'not_recorded')?.units ?? 0
}

/** "Calls that didn't succeed" lead sentence(s). */
export function failedLead(day: QuotaDay, f: QuotaFormat = {}): string {
  const failed = failedTotals(day)
  const when = day.is_today ? 'today' : `on ${dayName(day.date, f)}`
  if (failed.calls === 0) {
    return notRecordedUnits(day) > 0 ? `No call with a recorded result failed ${when}.` : `✓ Every call ${when} succeeded.`
  }
  let s = `${num(failed.units, f)} units (${pct(failed.units, day.units)} %) went on ${num(failed.calls, f)} ${failed.calls === 1 ? 'call' : 'calls'} that didn't succeed.`
  const byOp = new Map<string, { units: number; calls: number }>()
  for (const o of day.outcomes) {
    if (!(failureOrder as readonly string[]).includes(o.outcome)) continue
    for (const op of o.operations) {
      const v = byOp.get(op.operation_type) ?? { units: 0, calls: 0 }
      byOp.set(op.operation_type, { units: v.units + op.units, calls: v.calls + op.calls })
    }
  }
  const top = [...byOp.entries()].sort((a, b) => b[1].units - a[1].units)[0]
  if (top && top[1].units * 2 >= failed.units) {
    s += ` Most of them (${num(top[1].units, f)} units) were ${num(top[1].calls, f)} ${top[1].calls === 1 ? 'call' : 'calls'} of “${callName(top[0])}”.`
  }
  return s
}

/** Units left today, from the forecast (today) or the day's own numbers. */
export function todayLeft(today: QuotaInsights): number {
  if (today.forecast) return today.forecast.remaining
  return Math.max(0, today.day.limit - today.day.units)
}
