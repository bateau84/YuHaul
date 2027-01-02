// "Yu & looks" settings (Depot Board design §8, §9.5). Stored per browser;
// no server setting. Changes apply immediately to every mounted Yu.
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Chattiness } from './speech'

export type MotionLevel = 'still' | 'cozy' | 'lively'
// Yu's look (§6.0, owner decision 2026-12-11): the TV on a rolling cart, or
// the first van ("Classic").
export type YuLook = 'tv-cart' | 'classic'
export type TimeFormat = 'default' | '12-hour' | '24-hour'

export interface YuPrefs {
  seasonalOutfits: boolean
  timeOfDaySky: boolean
  motion: MotionLevel
  chattiness: Chattiness
  look: YuLook
  timeFormat: TimeFormat
}

export const defaultYuPrefs: YuPrefs = {
  seasonalOutfits: true,
  timeOfDaySky: true,
  motion: 'cozy',
  chattiness: 'chatty',
  look: 'tv-cart',
  timeFormat: 'default',
}

const PREFS_KEY = 'yuhaul.yu-looks'
const PAUSE_KEY = 'yuhaul.yu-paused'
const CHANGE = 'yuhaul:yu-prefs'

function parsePrefs(raw: string | null): YuPrefs {
  if (!raw) return defaultYuPrefs
  try {
    const p = JSON.parse(raw) as Partial<YuPrefs>
    return {
      seasonalOutfits: typeof p.seasonalOutfits === 'boolean' ? p.seasonalOutfits : defaultYuPrefs.seasonalOutfits,
      timeOfDaySky: typeof p.timeOfDaySky === 'boolean' ? p.timeOfDaySky : defaultYuPrefs.timeOfDaySky,
      motion: p.motion === 'still' || p.motion === 'cozy' || p.motion === 'lively' ? p.motion : defaultYuPrefs.motion,
      chattiness: p.chattiness === 'brief' || p.chattiness === 'chatty' ? p.chattiness : defaultYuPrefs.chattiness,
      look: p.look === 'tv-cart' || p.look === 'classic' ? p.look : defaultYuPrefs.look,
      timeFormat: p.timeFormat === '12-hour' || p.timeFormat === '24-hour' ? p.timeFormat : 'default',
    }
  } catch {
    return defaultYuPrefs
  }
}

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}

function write(storage: () => Storage, key: string, value: string): boolean {
  try {
    storage().setItem(key, value)
    return true
  } catch {
    return false
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === PREFS_KEY || event.key === null) {
      refreshStoredPrefs()
    }
    onChange()
  }
  window.addEventListener(CHANGE, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(CHANGE, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

// Cache by raw string so useSyncExternalStore gets a stable snapshot.
let cachedRaw: string | null | undefined
let cachedPrefs = defaultYuPrefs
let pendingPrefs: Partial<YuPrefs> = {}
let memoryPrefs: YuPrefs | null = null
let observedTimeFormat = defaultYuPrefs.timeFormat
// Monotonic so a later return to the original format stays non-live too.
let timeFormatRevision = 0

function updateStoredPrefs(raw: string | null) {
  if (raw === cachedRaw) return
  cachedRaw = raw
  cachedPrefs = parsePrefs(raw)
}

function refreshStoredPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    const previousRaw = cachedRaw
    updateStoredPrefs(raw)
    const nextPending = withoutStoredValues(cachedPrefs, pendingPrefs)
    const pendingChanged = Object.keys(nextPending).length !== Object.keys(pendingPrefs).length
    pendingPrefs = nextPending
    if (raw !== previousRaw || pendingChanged) memoryPrefs = null
    observeTimeFormat()
  } catch {
    // Keep the last durable snapshot when storage cannot be read.
  }
}

function withoutStoredValues(base: YuPrefs, changes: Partial<YuPrefs>): Partial<YuPrefs> {
  const pending = { ...changes }
  for (const key of Object.keys(pending) as Array<keyof YuPrefs>) {
    if (pending[key] === base[key]) delete pending[key]
  }
  return pending
}

function prefsSnapshot(): YuPrefs {
  refreshStoredPrefs()
  return cachedPrefsSnapshot()
}

function cachedPrefsSnapshot(): YuPrefs {
  if (Object.keys(pendingPrefs).length === 0) return cachedPrefs
  if (!memoryPrefs) memoryPrefs = { ...cachedPrefs, ...pendingPrefs }
  return memoryPrefs
}

function observeTimeFormat() {
  const current = cachedPrefsSnapshot().timeFormat
  if (current !== observedTimeFormat) {
    observedTimeFormat = current
    timeFormatRevision++
  }
}

export function setYuPrefs(patch: Partial<YuPrefs>) {
  refreshStoredPrefs()
  const next = { ...cachedPrefs, ...pendingPrefs, ...patch }
  const saved = write(() => localStorage, PREFS_KEY, JSON.stringify(next))
  if (saved) {
    cachedRaw = JSON.stringify(next)
    cachedPrefs = next
    pendingPrefs = {}
  } else {
    pendingPrefs = withoutStoredValues(cachedPrefs, { ...pendingPrefs, ...patch })
  }
  memoryPrefs = null
  observeTimeFormat()
  window.dispatchEvent(new Event(CHANGE))
  return saved
}

export function isTimeFormatMemoryOnly(): boolean {
  refreshStoredPrefs()
  return pendingPrefs.timeFormat !== undefined && pendingPrefs.timeFormat !== cachedPrefs.timeFormat
}

export function getTimeFormatRevision(): number {
  prefsSnapshot()
  return timeFormatRevision
}

export function useYuPrefs(): YuPrefs {
  return useSyncExternalStore(subscribe, prefsSnapshot, () => defaultYuPrefs)
}

export function formatClock(
  date: Date,
  options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' },
  format: TimeFormat = prefsSnapshot().timeFormat,
  locales?: string | string[],
): string {
  if (format === 'default') return date.toLocaleTimeString(locales, options)
  const formatOptions = { ...options }
  delete formatOptions.hour12
  delete formatOptions.hourCycle
  return date.toLocaleTimeString(locales, { ...formatOptions, hourCycle: format === '12-hour' ? 'h12' : 'h23' })
}

export function formatDateTime(date: Date, locales?: string | string[]): string {
  const format = prefsSnapshot().timeFormat
  if (format === 'default') return date.toLocaleString(locales)
  return date.toLocaleString(locales, { hourCycle: format === '12-hour' ? 'h12' : 'h23' })
}

// "Pause animation" lasts for the current browser session.
const pausedSnapshot = () => read(() => sessionStorage, PAUSE_KEY) === '1'
export function setAnimationPaused(paused: boolean) {
  write(() => sessionStorage, PAUSE_KEY, paused ? '1' : '0')
  window.dispatchEvent(new Event(CHANGE))
}
export function useAnimationPaused(): boolean {
  return useSyncExternalStore(subscribe, pausedSnapshot, () => false)
}

const REDUCE = '(prefers-reduced-motion: reduce)'
function reducedSnapshot(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(REDUCE).matches
}
function subscribeReduced(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(REDUCE)
  mq.addEventListener?.('change', onChange)
  return () => mq.removeEventListener?.('change', onChange)
}
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, reducedSnapshot, () => false)
}

// Reduced motion and Pause both force Still, whatever the setting says.
export function effectiveMotion(setting: MotionLevel, reducedMotion: boolean, paused: boolean): MotionLevel {
  return reducedMotion || paused ? 'still' : setting
}

export function useEffectiveMotion(): MotionLevel {
  const { motion } = useYuPrefs()
  return effectiveMotion(motion, usePrefersReducedMotion(), useAnimationPaused())
}

// The current time, re-evaluated every minute and when the page regains focus.
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = window.setInterval(tick, intervalMs)
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [intervalMs])
  return now
}
