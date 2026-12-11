import type { FigureCount, FigureRate, FigureTrend, KeepStatus, TrendWindows } from '../types'
import type { FiguresRange } from '../api/analytics'

// Wording and numbers of the Insights channel figures (design: "Channel
// Figures — Insights · Channels and Channel Detail"). Nothing here judges a
// channel: no thresholds, colours or labels (BR-044 AC5, BR-045 AC8).

const grouping = new Intl.NumberFormat(undefined)

/** A count with the device locale's grouping: 2,269. */
export const formatCount = (n: number): string => grouping.format(n)

/** A rate with one decimal; above 0 but below 0.05% reads <0.1%, never 0.0%. */
export function formatPercent(value: number): string {
  const pct = value * 100
  if (pct > 0 && pct < 0.05) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

export const NOT_MEASURED = 'not measured'
export const NO_DATA = 'no data'

/** The main text of a rate cell. */
export function rateText(r: FigureRate): string {
  if (r.status === 'measured') return formatPercent(r.value)
  return r.status === 'no_data' ? NO_DATA : NOT_MEASURED
}

/**
 * The muted second line of a rate cell: the counts behind a measured rate, or
 * the empty side of a no-data rate (`0 picked up`). Nothing for not measured.
 */
export function rateCounts(r: FigureRate, denominatorNoun: string): string | null {
  if (r.status === 'measured') return `${formatCount(r.numerator)} of ${formatCount(r.denominator)}`
  if (r.status === 'no_data') return `0 ${denominatorNoun}`
  return null
}

/** Whether a cell's text is an unknown value, shown in the muted ink. */
export const isUnknownText = (text: string): boolean => text === NOT_MEASURED || text === NO_DATA

export function countText(c: FigureCount): string {
  return c.status === 'measured' ? formatCount(c.value) : NOT_MEASURED
}

// --- Period ------------------------------------------------------------------

export type PeriodPreset = 'all' | '30d' | '90d' | '365d' | 'custom'
export const PERIOD_PRESETS: ReadonlyArray<readonly [PeriodPreset, string]> = [
  ['all', 'All time'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['365d', 'Last 365 days'],
  ['custom', 'Custom'],
]

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

function isDay(v: string | null): v is string {
  if (!v || !DAY_RE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

export interface PeriodChoice {
  preset: PeriodPreset
  /** The custom inputs, as typed (custom only). */
  customFrom: string
  customTo: string
  /** The range to request; undefined for all time or an unusable custom range. */
  range?: FiguresRange
  /** A custom range that cannot be used yet (one date missing) loads nothing. */
  incomplete: boolean
  error?: string
}

/** Reads ?period&from&to. Missing or invalid values fall back to all time. */
export function parsePeriod(params: URLSearchParams, today: Date): PeriodChoice {
  const raw = params.get('period')
  const preset: PeriodPreset = PERIOD_PRESETS.some(([p]) => p === raw) ? (raw as PeriodPreset) : 'all'
  const base = { preset, customFrom: '', customTo: '', incomplete: false }
  if (preset === 'all') return base
  if (preset === 'custom') {
    const from = params.get('from') ?? ''
    const to = params.get('to') ?? ''
    const choice = { ...base, customFrom: from, customTo: to }
    if (!isDay(from) || !isDay(to)) return { ...choice, incomplete: true }
    if (from > to) return { ...choice, incomplete: true, error: 'From date must be on or before to date.' }
    return { ...choice, range: { from, to } }
  }
  const days = Number.parseInt(preset, 10)
  const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000)
  return { ...base, range: { from: isoDay(from), to: isoDay(to) } }
}

// The design's month spelling ("1 Sep"), independent of the ICU build.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayMonth = { format: (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }
/** A UTC date as "12 Sep 2026". */
export const dayMonthYear = { format: (d: Date) => `${dayMonth.format(d)} ${d.getUTCFullYear()}` }
const asDate = (day: string) => new Date(`${day}T00:00:00Z`)

/** The period as Yu says it: "All time", "Last 30 days", "From 1 Sep to 30 Nov". */
export function periodName(choice: PeriodChoice): string {
  if (!choice.range) return 'All time'
  if (choice.preset !== 'custom') return PERIOD_PRESETS.find(([p]) => p === choice.preset)?.[1] ?? 'All time'
  return `From ${dayMonth.format(asDate(choice.range.from))} to ${dayMonth.format(asDate(choice.range.to))}`
}

/** The period in a sentence fragment: "all time" or "from 12 Sep 2026 to 11 Dec 2026". */
export function periodPhrase(range?: FiguresRange): string {
  if (!range) return 'all time'
  return `from ${dayMonthYear.format(asDate(range.from))} to ${dayMonthYear.format(asDate(range.to))}`
}

/** The period sentence of the figures header (BR-044 AC1, BR-045 AC1). */
export function periodSentence(range?: FiguresRange): string {
  if (!range) return 'All time: videos picked up by production hauls so far. Delivered and kept count those same videos, whenever it happened.'
  return `Videos picked up by production hauls ${periodPhrase(range)}. Delivered (added to at least one playlist) and kept count those same videos, whenever it happened.`
}

export const CUT_SHORT_SENTENCE =
  'Videos found by a haul whose scan was cut short count once that haul has ended, so Picked up can be higher than Discovered in Insights · Trends, which counts only hauls that finished discovery.'

export const OWN_FIGURES_STATEMENT = "These are YuHaul's own figures, counted from its own hauls and keeper checks. They don't come from YouTube."
export const CLOSING_STATEMENT = "YuHaul's own figures, not from YouTube."

// --- Keep line ---------------------------------------------------------------

export interface KeepLine {
  text: string
  link: string
}

/** The one line above the figures that says why kept is not measured. */
export function keepLine(keep: KeepStatus): KeepLine {
  switch (keep.reason) {
    case 'no_keeper_designated':
      return { text: "Kept: not measured. No keeper playlist is chosen, so YuHaul doesn't know which videos you kept.", link: 'Choose keeper playlists' }
    case 'no_counting_keeper':
      return { text: "Kept: not measured. Your keeper playlists aren't counted, because routes deliver to them.", link: 'Review keeper playlists' }
    default:
      return { text: "Kept: not measured yet. YuHaul hasn't finished its first check of your keeper playlists.", link: 'Keeper playlists' }
  }
}

export const KEEPER_SETTINGS = '/settings#keeper-playlists'

// --- Trend -------------------------------------------------------------------

const ARROWS = { up: '↑', down: '↓', unchanged: '=' } as const

/** The visible trend line: `↓ 12.0% → 3.0%`, earlier period first. A period
 *  with nothing picked up makes the whole trend no data; trendCounts names it. */
export function trendText(t: FigureTrend): string {
  if (t.recent.status === 'no_data' || t.earlier.status === 'no_data') return NO_DATA
  const arrow = t.direction ? `${ARROWS[t.direction]} ` : ''
  return `${arrow}${rateText(t.earlier)} → ${rateText(t.recent)}`
}

/** The muted counts line of a trend, or the empty period for no data. */
export function trendCounts(t: FigureTrend, w: TrendWindows): string | null {
  const recentEmpty = t.recent.status === 'no_data'
  const earlierEmpty = t.earlier.status === 'no_data'
  if (recentEmpty && earlierEmpty) return 'nothing picked up in either period'
  if (recentEmpty) return `nothing picked up in the last ${w.recent.days} days`
  if (earlierEmpty) return `nothing picked up in the ${w.earlier.days} days before`
  const part = (r: FigureRate) => (r.status === 'measured' ? `${formatCount(r.numerator)} of ${formatCount(r.denominator)}` : NOT_MEASURED)
  if (t.recent.status === 'not_measured' && t.earlier.status === 'not_measured') return null
  return `${part(t.earlier)} → ${part(t.recent)}`
}

/** The sentence a screen reader hears instead of the arrow and symbols. */
export function trendSentence(t: FigureTrend, w: TrendWindows): string {
  if (t.recent.status === 'no_data' || t.earlier.status === 'no_data') {
    const where =
      t.recent.status === 'no_data' && t.earlier.status === 'no_data'
        ? 'in either period'
        : t.recent.status === 'no_data'
          ? `in the last ${w.recent.days} days`
          : `in the ${w.earlier.days} days before`
    return `No data: nothing was picked up ${where}.`
  }
  const part = (r: FigureRate) =>
    r.status === 'measured' ? `${formatPercent(r.value)} (${formatCount(r.numerator)} of ${formatCount(r.denominator)})` : rateText(r)
  const before = `in the ${w.earlier.days} days before`
  const recent = `in the last ${w.recent.days} days`
  if (t.direction === 'up') return `Up from ${part(t.earlier)} ${before} to ${part(t.recent)} ${recent}.`
  if (t.direction === 'down') return `Down from ${part(t.earlier)} ${before} to ${part(t.recent)} ${recent}.`
  if (t.direction === 'unchanged') return `Unchanged at ${part(t.recent)}, ${before} and ${recent}.`
  return `${part(t.earlier)} ${before}, ${part(t.recent)} ${recent}.`
}
