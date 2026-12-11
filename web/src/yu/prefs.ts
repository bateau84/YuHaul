// "Yu & looks" settings (Depot Board design §8, §9.5). Stored per browser;
// no server setting. Changes apply immediately to every mounted Yu.
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Chattiness } from './speech'

export type MotionLevel = 'still' | 'cozy' | 'lively'
// Yu's look (§6.0, owner decision 2026-12-11): the TV on a rolling cart, or
// the first van ("Classic").
export type YuLook = 'tv-cart' | 'classic'

export interface YuPrefs {
  seasonalOutfits: boolean
  timeOfDaySky: boolean
  motion: MotionLevel
  chattiness: Chattiness
  look: YuLook
}

export const defaultYuPrefs: YuPrefs = {
  seasonalOutfits: true,
  timeOfDaySky: true,
  motion: 'cozy',
  chattiness: 'chatty',
  look: 'tv-cart',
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

function write(storage: () => Storage, key: string, value: string) {
  try {
    storage().setItem(key, value)
  } catch {
    // Storage unavailable (private mode, quota): the change lasts for this page only.
  }
  window.dispatchEvent(new Event(CHANGE))
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE, onChange)
    window.removeEventListener('storage', onChange)
  }
}

// Cache by raw string so useSyncExternalStore gets a stable snapshot.
let cachedRaw: string | null | undefined
let cachedPrefs = defaultYuPrefs
function prefsSnapshot(): YuPrefs {
  const raw = read(() => localStorage, PREFS_KEY)
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedPrefs = parsePrefs(raw)
  }
  return cachedPrefs
}

export function setYuPrefs(patch: Partial<YuPrefs>) {
  write(() => localStorage, PREFS_KEY, JSON.stringify({ ...prefsSnapshot(), ...patch }))
}

export function useYuPrefs(): YuPrefs {
  return useSyncExternalStore(subscribe, prefsSnapshot, () => defaultYuPrefs)
}

// "Pause animation" lasts for the current browser session.
const pausedSnapshot = () => read(() => sessionStorage, PAUSE_KEY) === '1'
export function setAnimationPaused(paused: boolean) {
  write(() => sessionStorage, PAUSE_KEY, paused ? '1' : '0')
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
