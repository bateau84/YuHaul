// The design clock swaps Date.prototype's local-time methods for UTC ones;
// restoring must reinstate the real local-time behaviour, however often the
// runtime was installed. Only meaningful in a non-UTC zone: run with
// TZ=Europe/Oslo or TZ=America/New_York.
import { afterEach, expect, it } from 'vitest'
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
