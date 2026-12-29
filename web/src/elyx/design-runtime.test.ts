// Restoring must put back exactly what the first install replaced: the real
// local-time behaviour (only meaningful in a non-UTC zone: run with
// TZ=Europe/Oslo or TZ=America/New_York), the globals present before it, and
// each storage key's earlier value or absence.
import { afterEach, expect, it, vi } from 'vitest'
import { answer } from './fixtures'
import { installDesignRuntime, restoreDesignRuntime, type DesignRuntime } from './design-runtime'

const runtime: DesignRuntime = { scenario: 'ready', date: '2026-12-24T23:30:00Z', motion: 'cozy', look: 'tv-cart', reducedMotion: false }

function localReading(d: Date) {
  return {
    fullYear: d.getFullYear(),
    month: d.getMonth(),
    date: d.getDate(),
    day: d.getDay(),
    hours: d.getHours(),
    minutes: d.getMinutes(),
    timezoneOffset: d.getTimezoneOffset(),
    time: d.toLocaleTimeString('en-GB'),
  }
}

// The environment's own matchMedia property (an accessor in vitest's jsdom).
const initialMatchMedia = window.matchMedia
const matchMediaProperty = Object.getOwnPropertyDescriptor(window, 'matchMedia')

afterEach(() => {
  restoreDesignRuntime()
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  expect(window.matchMedia).toBe(initialMatchMedia)
  expect(Object.getOwnPropertyDescriptor(window, 'matchMedia')).toEqual(matchMediaProperty)
})

it('restores local time after repeated installs', () => {
  const instant = Date.parse(runtime.date)
  const before = localReading(new Date(instant))

  installDesignRuntime(runtime)
  installDesignRuntime(runtime)
  restoreDesignRuntime()

  expect(localReading(new Date(instant))).toEqual(before)
})

it('formats dates with the default fields while installed', () => {
  installDesignRuntime(runtime)
  const d = new Date(runtime.date)
  expect(d.toLocaleString('en-US')).toBe('12/24/2026, 11:30:00 PM')
  expect(d.toLocaleDateString('en-US')).toBe('12/24/2026')
  expect(d.toLocaleTimeString('en-US')).toBe('11:30:00 PM')
  expect(d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })).toBe('11:30 PM')
})

it('restores earlier storage values and absences after repeated installs', () => {
  localStorage.setItem('yuhaul.yu-looks', '{"look":"classic","chattiness":"brief"}')
  localStorage.setItem('yuhaul.yu.proud-seen-run', '99')
  sessionStorage.setItem('yuhaul.yu-paused', '1')
  const before = { local: { ...localStorage }, session: { ...sessionStorage } }

  installDesignRuntime({ ...runtime, scenario: 'proud' })
  installDesignRuntime(runtime)
  restoreDesignRuntime()

  expect({ local: { ...localStorage }, session: { ...sessionStorage } }).toEqual(before)
})

it('restores the globals that were there before the first install', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const matchMedia = vi.fn()
  // Assignment would mutate jsdom’s accessor even after restoring its descriptor.
  vi.stubGlobal('matchMedia', matchMedia)

  installDesignRuntime(runtime)
  installDesignRuntime(runtime)
  restoreDesignRuntime()

  expect(globalThis.fetch).toBe(fetch)
  expect(window.matchMedia).toBe(matchMedia)
})

it('removes matchMedia on restore when there was no own property', () => {
  // Let Vitest put the host descriptor back even if this test fails.
  vi.stubGlobal('matchMedia', undefined)
  expect(Reflect.deleteProperty(window, 'matchMedia')).toBe(true)
  installDesignRuntime(runtime)
  expect(window.matchMedia).toBeTypeOf('function')
  restoreDesignRuntime()
  expect(Object.hasOwn(window, 'matchMedia')).toBe(false)
})

it('rejects an unknown sheet scenario before changing globals or storage', () => {
  const original = { date: Date, fetch, local: { ...localStorage } }
  expect(() => installDesignRuntime({ ...runtime, scenario: 'raedy' } as unknown as DesignRuntime))
    .toThrow(/Unknown.*raedy/)
  expect({ date: Date, fetch, local: { ...localStorage } }).toEqual(original)
})

it.each(['08:00:00', '08:00:01', '08:20:59'])('rejects an exhausted haul that cannot fit since reset at %s UTC', (time) => {
  const original = { date: Date, fetch, local: { ...localStorage } }
  const date = `2026-11-18T${time}Z`
  expect(() => installDesignRuntime({ ...runtime, scenario: 'out-of-fuel', date })).toThrow(/out-of-fuel.*21 minutes/)
  expect({ date: Date, fetch, local: { ...localStorage } }).toEqual(original)
})

it.each([
  ['ill', '00:40:59'],
  ['stuck', '08:59:59'],
  ['sc-101', '06:01:59'],
  ['sc-101', '09:00:00'],
  ['sc-101', '23:10:00'],
] as const)('rejects an impossible %s fixture at %s UTC before installing shims', (scenario, time) => {
  const date = `2026-12-09T${time}Z`
  const original = { date: Date, fetch, media: window.matchMedia, local: { ...localStorage }, session: { ...sessionStorage } }
  expect(() => installDesignRuntime({ ...runtime, scenario, date })).toThrow(scenario)
  expect({ date: Date, fetch, media: window.matchMedia, local: { ...localStorage }, session: { ...sessionStorage } }).toEqual(original)
  expect(() => answer(scenario, new Date(date), '/api/runs')).toThrow(scenario)
})

it.each([
  ['ill', '00:41:00'],
  ['stuck', '09:00:00'],
  ['sc-101', '06:02:00'],
  ['sc-101', '08:59:59'],
] as const)('accepts %s at %s UTC on the valid side of the boundary', (scenario, time) => {
  const date = `2026-12-09T${time}Z`
  installDesignRuntime({ ...runtime, scenario, date })
  expect(answer(scenario, new Date(date), '/api/overview').ok).toBe(true)
})
