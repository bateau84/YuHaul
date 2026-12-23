// Restoring must put back exactly what the first install replaced: the real
// local-time behaviour (only meaningful in a non-UTC zone: run with
// TZ=Europe/Oslo or TZ=America/New_York), the globals present before it, and
// each storage key's earlier value or absence.
import { afterEach, expect, it, vi } from 'vitest'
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

afterEach(() => {
  restoreDesignRuntime()
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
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
  window.matchMedia = matchMedia

  installDesignRuntime(runtime)
  installDesignRuntime(runtime)
  restoreDesignRuntime()

  expect(globalThis.fetch).toBe(fetch)
  expect(window.matchMedia).toBe(matchMedia)
  delete (window as { matchMedia?: unknown }).matchMedia
})

it('sets the confetti memory each install, as it does the proud memory', () => {
  installDesignRuntime({ ...runtime, scenario: 'proud' })
  // A lively proud render remembers its confetti (useConfettiOnce).
  localStorage.setItem('yuhaul.yu.confetti-run', '157')
  installDesignRuntime({ ...runtime, scenario: 'proud' })
  expect(localStorage.getItem('yuhaul.yu.confetti-run')).toBeNull()
  installDesignRuntime(runtime)
  expect(localStorage.getItem('yuhaul.yu.confetti-run')).toBe('157')
})
