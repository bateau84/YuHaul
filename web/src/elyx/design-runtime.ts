// Design-time browser shims (Elyx only, never imported by the app): a fixed
// clock, the fixture fetch, Yu's per-browser preferences and reduced motion.
// They replace globals, so DesignApp installs them before the app renders and
// tests call restoreDesignRuntime() afterwards.
import { answer, type Scenario } from './fixtures'
import type { MotionLevel, YuLook } from '../yu/prefs'

export interface DesignRuntime {
  scenario: Scenario
  date: string
  motion: MotionLevel
  look: YuLook
  reducedMotion: boolean
}

const RealDate = Date
const RealDateTimeFormat = Intl.DateTimeFormat
const realFetch = globalThis.fetch
const realMatchMedia = typeof window !== 'undefined' ? window.matchMedia : undefined

const PREFS_KEY = 'yuhaul.yu-looks'
const PROUD_KEY = 'yuhaul.yu.proud-seen-run'
const PROUD_RUN = '157'
const REDUCE = '(prefers-reduced-motion: reduce)'

// A UTC design clock: new Date() and Date.now() return `iso`, and local-time
// reads and writes behave as UTC, so the sky, greeting and displayed times agree
// whatever zone the render machine is in.
const localToUtc = ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'] as const
const localeMethods = ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const

// The fields each method shows when none are asked for (ECMA-402 ToDateTimeOptions).
// Spelled out because Elyx shows only the date for options that hold just timeZone.
const dateFields: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' }
const timeFields: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: 'numeric', second: 'numeric' }
const defaultFields: Record<(typeof localeMethods)[number], Intl.DateTimeFormatOptions> = {
  toLocaleString: { ...dateFields, ...timeFields },
  toLocaleDateString: dateFields,
  toLocaleTimeString: timeFields,
}
const fieldKeys = ['weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName', 'dateStyle', 'timeStyle'] as const

function withDefaultFields(method: (typeof localeMethods)[number], options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  const asked = options !== undefined && fieldKeys.some((k) => options[k] !== undefined)
  return asked ? { ...options } : { ...options, ...defaultFields[method] }
}

function utcOptions(options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  return { ...options, timeZone: options?.timeZone ?? 'UTC' }
}

// Elyx's runtime does not give subclass instances the subclass prototype, so
// the local-time methods are swapped on Date.prototype itself while installed.
// The real methods are captured once, at load, before any swap, so restoring
// always reinstates them however often the runtime was installed.
type DateMethod = (this: Date, ...args: unknown[]) => unknown
const dateProto = RealDate.prototype as unknown as Record<string, DateMethod>
const swapped = [
  ...localToUtc.map((part) => `get${part}`),
  ...localToUtc.filter((part) => part !== 'Day').map((part) => `set${part}`),
  'getTimezoneOffset',
  ...localeMethods,
]
const realDateMethods = new Map(swapped.map((name) => [name, dateProto[name]]))
const realDateMethod = (name: string) => realDateMethods.get(name) ?? dateProto[name]

function makeLocalTimeUtc(): void {
  for (const part of localToUtc) {
    dateProto[`get${part}`] = dateProto[`getUTC${part}`]
    if (part !== 'Day') dateProto[`set${part}`] = dateProto[`setUTC${part}`]
  }
  dateProto.getTimezoneOffset = () => 0
  for (const m of localeMethods) {
    const original = realDateMethod(m)
    dateProto[m] = function (this: Date, locales?: unknown, options?: unknown) {
      return original.call(this, locales, utcOptions(withDefaultFields(m, options as Intl.DateTimeFormatOptions | undefined)))
    }
  }
}

function restoreLocalTime(): void {
  for (const [name, method] of realDateMethods) dateProto[name] = method
}

function fixedDate(iso: string): DateConstructor {
  const fixed = new RealDate(iso).getTime()
  if (Number.isNaN(fixed)) throw new Error(`DesignApp: date is not an ISO timestamp: ${iso}`)
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(fixed)
      // Local components (new Date(y, m, d, ...)) are read as UTC.
      else if (args.length >= 2) super(RealDate.UTC(...(args as [number, number])))
      else super(args[0] as string | number | Date)
    }
    static now() {
      return fixed
    }
  }
  return FixedDate as DateConstructor
}

// Intl.DateTimeFormat defaults to UTC (also what the app reads as the viewer's zone).
function utcDateTimeFormat(): typeof Intl.DateTimeFormat {
  const Format = function (locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
    return new RealDateTimeFormat(locales, utcOptions(options))
  } as unknown as typeof Intl.DateTimeFormat
  Format.supportedLocalesOf = RealDateTimeFormat.supportedLocalesOf
  Object.defineProperty(Format, 'prototype', { value: RealDateTimeFormat.prototype })
  return Format
}

function mediaList(query: string, matches: boolean): MediaQueryList {
  return {
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }
}

export function installDesignRuntime(r: DesignRuntime): void {
  const now = new RealDate(r.date)
  globalThis.Date = fixedDate(r.date)
  makeLocalTimeUtc()
  Intl.DateTimeFormat = utcDateTimeFormat()

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return answer(r.scenario, now, url)
  }) as unknown as typeof fetch

  window.matchMedia = (query: string) =>
    query === REDUCE ? mediaList(query, r.reducedMotion) : realMatchMedia ? realMatchMedia.call(window, query) : mediaList(query, false)

  localStorage.setItem(PREFS_KEY, JSON.stringify({ motion: r.motion, look: r.look }))
  // Proud only while this browser has not shown haul 157 as proud (useProud).
  if (r.scenario === 'proud') localStorage.removeItem(PROUD_KEY)
  else localStorage.setItem(PROUD_KEY, PROUD_RUN)
}

export function restoreDesignRuntime(): void {
  globalThis.Date = RealDate
  restoreLocalTime()
  Intl.DateTimeFormat = RealDateTimeFormat
  globalThis.fetch = realFetch
  if (realMatchMedia) window.matchMedia = realMatchMedia
  else delete (window as { matchMedia?: unknown }).matchMedia
  localStorage.removeItem(PREFS_KEY)
  localStorage.removeItem(PROUD_KEY)
}
