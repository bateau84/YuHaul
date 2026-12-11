// Lively's idle flourishes (Depot Board design §8, 2026-12-11): a short
// movement every 8–14 s (Hauling: a bump every 3–5 s), at a random point in
// that window, chosen from the mood's own set. Worried, ill or asleep moods
// have none. Nothing plays under Cozy or Still (Pause and reduced motion give
// Still), and nothing plays while focus is inside the stage.
import { useEffect, useRef, useState } from 'react'
import type { Mood } from './mood'
import type { MotionLevel } from './prefs'

export type Flourish = 'hop' | 'look' | 'double-hop' | 'bump'

const sets: Partial<Record<Mood, readonly Flourish[]>> = {
  ready: ['hop', 'look'],
  proud: ['double-hop'],
  hauling: ['bump'],
}

// How long each plays; yu.css animates them for the same time.
export const flourishMs: Record<Flourish, number> = {
  hop: 500,
  look: 1000,
  'double-hop': 1000,
  bump: 400,
}

function window_(mood: Mood): [number, number] {
  return mood === 'hauling' ? [3_000, 5_000] : [8_000, 14_000]
}

export function useFlourish(mood: Mood, motion: MotionLevel, suppressed: boolean): Flourish | null {
  const [current, setCurrent] = useState<Flourish | null>(null)
  const suppressedRef = useRef(suppressed)
  useEffect(() => {
    suppressedRef.current = suppressed
  }, [suppressed])
  const set = motion === 'lively' ? sets[mood] : undefined

  useEffect(() => {
    if (!set) return
    let timer: number
    const [min, max] = window_(mood)
    const schedule = () => {
      timer = window.setTimeout(fire, min + Math.random() * (max - min))
    }
    const fire = () => {
      // Focus inside the stage: skip this one and wait for the next window.
      if (suppressedRef.current) return schedule()
      const f = set[Math.floor(Math.random() * set.length)]
      setCurrent(f)
      timer = window.setTimeout(() => {
        setCurrent(null)
        schedule()
      }, flourishMs[f])
    }
    schedule()
    return () => {
      window.clearTimeout(timer)
      setCurrent(null)
    }
  }, [set, mood])

  // Leaving Lively, or focus arriving, returns Yu to rest at once.
  return set && !suppressed ? current : null
}
