// Yu's speech (Depot Board design §6.3 and §7). Templates are filled with
// real data only: a template whose data is missing is not used.
import type { Outfit } from './calendar'
import type { AccountNeed } from './board'
import type { Mood } from './mood'
import type { Sky } from './sky'
import type { Run } from '../types'
import { illBoardBubble } from './hauls'
import { formatClock } from './prefs'
import { readyText, viewerOptions, scheduleNeedsYou, scheduleNeedsYouText, type ScheduleStatus } from '../lib/schedule'

export interface BubbleAction {
  label: string
  // A link to a real page, or an existing action (for example Try again).
  to?: string
  // An in-page link ("#id"): following it moves focus to that element.
  href?: string
  onClick?: () => void
}

export interface BubbleData {
  text: string
  actions?: BubbleAction[]
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export interface BoardSpeechData {
  // The server's schedule_status; undefined or null: not known on this page.
  schedule?: ScheduleStatus | null
  // The clock "today" and "tomorrow" are counted from (default: now).
  now?: Date
  runId?: number
  deliveredCount?: number
  // The finished production haul needed for the Proud decision is unknown.
  proudInputUnknown?: boolean
  phaseLabel?: string
  deferredCount?: number
  quotaResetTime?: string
  errorCount?: number
  account?: AccountNeed | null
  onRetry?: () => void
  // Second bubble: a route whose last match is older than 14 days.
  quietRoute?: { number: string; name: string; days: number }
  // Ill: the Board's latest finished production haul, saved as failed.
  failedRun?: Run
}

// Ready (§6.3): when the next haul is, in the viewer's zone, or why
// scheduled hauls are stopped.
function readyBubble(d: BoardSpeechData, allQuiet = true): BubbleData {
  return readyText(d.schedule, d.now ?? new Date(), viewerOptions(), allQuiet)
}

// Needs you (schedule), §6.3: the saved schedule zone can't be loaded.
export function scheduleBubble(s: ScheduleStatus, to = '/settings#schedule'): BubbleData {
  return { text: scheduleNeedsYouText(s), actions: [{ label: 'Fix the schedule', ...(to.startsWith('#') ? { href: to } : { to }) }] }
}

// Needs you (account), §6.3: reconnect an account YouTube stopped accepting;
// connect one that was never connected.
export function accountBubble(need: AccountNeed): BubbleData {
  return need === 'reconnect'
    ? { text: "YouTube isn't accepting my access. Can you reconnect me?", actions: [{ label: 'Reconnect', to: '/settings#youtube-account' }] }
    : { text: "I'm not connected to YouTube yet. Can you connect me?", actions: [{ label: 'Connect', to: '/settings#youtube-account' }] }
}

// A local clock time ("09:00"), or undefined when the time is missing or invalid.
export function clockTime(iso?: string): string | undefined {
  if (!iso) return undefined
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? undefined : formatClock(d, { hour: '2-digit', minute: '2-digit' }, undefined, [])
}

// Offline (§6.3): the only thing Yu says when the page's data is missing.
export function offlineBubble(onRetry?: () => void): BubbleData {
  return { text: "I can't reach the depot right now.", actions: onRetry ? [{ label: 'Try again', onClick: onRetry }] : undefined }
}

export function boardBubbles(mood: Mood, d: BoardSpeechData): BubbleData[] {
  const out: BubbleData[] = []
  switch (mood) {
    case 'offline':
      out.push(offlineBubble(d.onRetry))
      return out
    case 'needs-you':
      if (d.account) {
        out.push(accountBubble(d.account))
      } else if (d.schedule && scheduleNeedsYou(d.schedule)) {
        out.push(scheduleBubble(d.schedule))
      } else if ((d.errorCount ?? 0) > 0) {
        out.push({
          text: `${plural(d.errorCount!, 'thing', 'things')} went wrong and ${d.errorCount === 1 ? 'is' : 'are'} waiting in Errors.`,
          actions: [{ label: 'Open errors', to: '/errors' }],
        })
      }
      return out
    case 'stuck':
      if (d.runId !== undefined) {
        out.push({
          text: `Haul ${d.runId} stopped and I can't safely pick it up again.`,
          actions: [{ label: `Open haul ${d.runId}`, to: `/runs/${d.runId}` }],
        })
      }
      return out
    case 'hauling':
      if (d.runId !== undefined) {
        out.push({
          text: d.phaseLabel ? `Haul ${d.runId} is on the road: ${d.phaseLabel}.` : `Haul ${d.runId} is on the road.`,
        })
      }
      return out
    case 'ill':
      if (d.failedRun) out.push(illBoardBubble(d.failedRun))
      return out
    case 'out-of-fuel': {
      let text = "I've used up today's YouTube quota."
      // An empty holding bay is not worth a sentence, and there is nothing
      // for "them" to refer to.
      const waiting = d.deferredCount !== undefined && d.deferredCount > 0
      if (waiting) text += ` ${plural(d.deferredCount!, 'video is', 'videos are')} in the holding bay.`
      if (d.quotaResetTime) {
        text += waiting || d.deferredCount === undefined
          ? ` I'll take them after ${d.quotaResetTime}.`
          : ` I'll be back on the road after ${d.quotaResetTime}.`
      }
      out.push({ text })
      break
    }
    case 'proud':
      if (d.runId !== undefined && d.deliveredCount !== undefined) {
        out.push({ text: `I delivered ${plural(d.deliveredCount, 'video', 'videos')} in haul ${d.runId}.` })
      } else {
        out.push(readyBubble(d))
      }
      break
    case 'ready': {
      const bubble = readyBubble(d, !d.proudInputUnknown)
      if (bubble.text) out.push(bubble)
      break
    }
  }
  // Calm moods may add the quiet-route bubble.
  if (d.quietRoute && d.quietRoute.days > 14) {
    const r = d.quietRoute
    out.push({ text: `Route ${r.number} · ${r.name} hasn't added anything in ${r.days} days.` })
  }
  return out
}

export type Chattiness = 'chatty' | 'brief'

export interface GreetingContext {
  date: Date
  sky: Sky
  // null when seasonal outfits are off.
  outfit: Outfit | null
  solstice: boolean
}

export function greeting(c: GreetingContext): string {
  const m = c.date.getMonth() + 1
  const d = c.date.getDate()
  if (c.outfit !== null) {
    if (c.solstice) return 'Longest night of the year. From tomorrow the light comes back.'
    if (c.outfit === 'lucia') return 'Happy Lucia day!'
    if (c.outfit === 'midsummer') return 'Happy Midsummer!'
    if (c.outfit === 'may17') return 'Happy 17th of May!'
    if (c.outfit === 'new-year' && m === 1) return 'Happy New Year!'
    if (m === 12 && (d === 24 || d === 25)) return 'Merry Christmas!'
    if (c.outfit === 'easter') return 'Happy Easter!'
    if (m === 10 && d === 31) return 'Happy Halloween!'
  }
  switch (c.sky) {
    case 'morning':
      return 'Morning!'
    case 'day':
      return 'Hi!'
    case 'dusk':
      return 'Evening!'
    case 'night':
      return 'Still up?'
  }
}

// Chatty puts the greeting in front of the first bubble; Brief shows only facts.
export function withGreeting(bubbles: BubbleData[], chattiness: Chattiness, hello: string): BubbleData[] {
  if (chattiness === 'brief' || bubbles.length === 0) return bubbles
  const [first, ...rest] = bubbles
  return [{ ...first, text: `${hello} ${first.text}` }, ...rest]
}
