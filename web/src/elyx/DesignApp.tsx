// Design-time entry (Elyx only, never imported by the app): the real App at a
// chosen path, fed by deterministic fixtures, as main.tsx mounts it.
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { ToastProvider } from '../components/ToastProvider'
import type { MotionLevel, YuLook } from '../yu/prefs'
import type { Scenario } from './fixtures'
import { installDesignRuntime } from './design-runtime'

export interface DesignAppProps {
  /** App path to open, as in the browser address bar (for example `/` or `/routes`). */
  path?: string
  /**
   * Depot state the API fixtures describe.
   * proud: haul 157 delivered 3, not yet shown as proud. ready: same, already shown.
   * hauling: haul 158 running (routing). sc-103: haul 43 checking duplicates. sc-101: Christmas morning quota exhausted. needs-you: 2 errors. out-of-fuel: quota used up, 12 deferred.
   * ill: haul 157 failed while discovering videos. stuck: haul 158 saved as running but nothing executes it. first-run: no hauls, no routes. offline: the overview request fails.
   */
  scenario?: Scenario
  /** ISO timestamp the clock is fixed to. The design clock is UTC: sky, greeting, outfits and displayed times all read it in UTC. */
  date?: string
  /** Yu's motion setting (Settings → Yu & looks). */
  motion?: MotionLevel
  /** Yu's look: the TV on a rolling cart, or the classic van. */
  look?: YuLook
  /** The browser asks for reduced motion (forces Still). */
  reducedMotion?: boolean
  /** Show the whole page in one tall frame instead of a viewport-high window with its own scroll area. */
  fullPage?: boolean
}

export function DesignApp({
  path = '/',
  scenario = 'proud',
  date = scenario === 'sc-101' ? '2026-12-09T08:40:00Z'
    : scenario === 'sc-103' ? '2026-12-16T11:00:00Z'
    : '2026-11-18T11:00:00Z',
  motion = 'cozy',
  look = 'tv-cart',
  reducedMotion = false,
  fullPage = false,
}: DesignAppProps) {
  const key = JSON.stringify([path, scenario, date, motion, look, reducedMotion])
  // Globals must be in place before App's first render reads them, so they
  // are installed during render (idempotent); a prop change remounts the app.
  installDesignRuntime({ scenario, date, motion, look, reducedMotion })
  return (
    <MemoryRouter key={key} initialEntries={[path]}>
      <ToastProvider>
        {fullPage ? <div className="elyx-full-page"><App /></div> : <App />}
      </ToastProvider>
    </MemoryRouter>
  )
}

// RenderRoot leaves the router to DesignApp (React Router allows only one).
DesignApp.ownsRouter = true
