import { describe, expect, it } from 'vitest'
import { boardBubbles, greeting, withGreeting } from './speech'

describe('boardBubbles (design §6.3)', () => {
  it('Ready states the schedule only when it is known', () => {
    const now = new Date('2027-01-11T05:30:00Z')
    const at = new Date('2027-01-11T13:00:00Z')
    const local = -at.getTimezoneOffset()
    const off = `${local < 0 ? '-' : '+'}${String(Math.floor(Math.abs(local) / 60)).padStart(2, '0')}:${String(Math.abs(local) % 60).padStart(2, '0')}`
    const wall = new Date(at.getTime() + local * 60000).toISOString().slice(0, 19)
    const schedule = { state: 'on', enabled: true, next_run_at: `${wall}${off}`, zone: { source: 'saved' as const, name: 'Etc/Unknown', utc_offset_seconds: 0 } }
    const clock = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(boardBubbles('ready', { schedule, now })[0].text).toMatch(new RegExp(`^All quiet\\. Next haul (at|tomorrow at) ${clock}\\.$`))
    expect(boardBubbles('ready', { schedule: { ...schedule, state: 'off', enabled: false, next_run_at: null }, now })[0].text).toBe('All quiet. Scheduling is off.')
    expect(boardBubbles('ready', {})[0].text).toBe('All quiet.')
    expect(boardBubbles('ready', { schedule, now, proudInputUnknown: true })[0].text).toMatch(new RegExp(`^Next haul (at|tomorrow at) ${clock}\\.$`))
    expect(boardBubbles('ready', { proudInputUnknown: true })).toEqual([])
    const invalid = { ...schedule, state: 'expression_invalid', next_run_at: null }
    expect(boardBubbles('ready', { schedule: invalid, proudInputUnknown: true })[0]).toEqual({
      text: "Scheduled hauls are stopped: your saved schedule isn't one I understand.",
      actions: [{ label: 'Fix the schedule', to: '/settings#schedule' }],
    })
  })

  it('Needs you: account first, then the schedule zone, then errors', () => {
    const stopped = { state: 'zone_unavailable', enabled: true, next_run_at: null, zone: { source: 'saved' as const, name: 'Europe/Oslo', utc_offset_seconds: null } }
    expect(boardBubbles('needs-you', { schedule: stopped, errorCount: 2 })[0]).toEqual({
      text: "I can't start scheduled hauls: this server can't load their time zone, Europe/Oslo.",
      actions: [{ label: 'Fix the schedule', to: '/settings#schedule' }],
    })
    expect(boardBubbles('needs-you', { schedule: stopped, account: 'connect' })[0].actions?.[0].label).toBe('Connect')
    expect(boardBubbles('needs-you', { schedule: { ...stopped, enabled: false, state: 'off' }, errorCount: 2 })[0].actions?.[0].label).toBe('Open errors')
  })

  it('Out of fuel uses only the data it has', () => {
    expect(boardBubbles('out-of-fuel', { deferredCount: 12, quotaResetTime: '09:00' })[0].text).toBe(
      "I've used up today's YouTube quota. 12 videos are in the holding bay. I'll take them after 09:00.",
    )
    expect(boardBubbles('out-of-fuel', { deferredCount: 1 })[0].text).toBe(
      "I've used up today's YouTube quota. 1 video is in the holding bay.",
    )
  })

  it('Out of fuel with an empty holding bay says nothing about it', () => {
    expect(boardBubbles('out-of-fuel', { deferredCount: 0, quotaResetTime: '09:00' })[0].text).toBe(
      "I've used up today's YouTube quota. I'll be back on the road after 09:00.",
    )
    expect(boardBubbles('out-of-fuel', { deferredCount: 0 })[0].text).toBe("I've used up today's YouTube quota.")
  })

  it('Proud, Hauling, Stuck', () => {
    expect(boardBubbles('proud', { runId: 43, deliveredCount: 3 })[0].text).toBe('I delivered 3 videos in haul 43.')
    expect(boardBubbles('proud', { runId: 43, deliveredCount: 1 })[0].text).toBe('I delivered 1 video in haul 43.')
    expect(boardBubbles('hauling', { runId: 44, phaseLabel: 'Evaluating routes' })[0].text).toBe(
      'Haul 44 is on the road: Evaluating routes.',
    )
    expect(boardBubbles('hauling', { runId: 44 })[0].text).toBe('Haul 44 is on the road.')
    const stuck = boardBubbles('stuck', { runId: 7 })[0]
    expect(stuck.text).toBe("Haul 7 stopped and I can't safely pick it up again.")
    expect(stuck.actions).toEqual([{ label: 'Open haul 7', to: '/runs/7' }])
  })

  it('Needs you: account first, then errors, each with one real destination', () => {
    const account = boardBubbles('needs-you', { account: 'reconnect', errorCount: 3 })
    expect(account).toHaveLength(1)
    expect(account[0].text).toBe("YouTube isn't accepting my access. Can you reconnect me?")
    expect(account[0].actions?.[0]).toEqual({ label: 'Reconnect', to: '/settings#youtube-account' })
    const connect = boardBubbles('needs-you', { account: 'connect' })[0]
    expect(connect.text).toBe("I'm not connected to YouTube yet. Can you connect me?")
    expect(connect.actions).toEqual([{ label: 'Connect', to: '/settings#youtube-account' }])
    const errors = boardBubbles('needs-you', { errorCount: 3 })[0]
    expect(errors.text).toBe('3 things went wrong and are waiting in Errors.')
    expect(errors.actions).toEqual([{ label: 'Open errors', to: '/errors' }])
    expect(boardBubbles('needs-you', { errorCount: 1 })[0].text).toBe('1 thing went wrong and is waiting in Errors.')
  })

  it('Offline offers the existing retry action', () => {
    const retry = () => {}
    const b = boardBubbles('offline', { onRetry: retry })[0]
    expect(b.text).toBe("I can't reach the depot right now.")
    expect(b.actions?.[0]).toEqual({ label: 'Try again', onClick: retry })
  })

  it('adds the quiet-route bubble only past 14 days and only for calm moods', () => {
    const quietRoute = { number: '02', name: 'Ambient', days: 15 }
    expect(boardBubbles('ready', { quietRoute })[1].text).toBe("Route 02 · Ambient hasn't added anything in 15 days.")
    expect(boardBubbles('ready', { quietRoute: { ...quietRoute, days: 14 } })).toHaveLength(1)
    expect(boardBubbles('needs-you', { errorCount: 1, quietRoute })).toHaveLength(1)
  })

  it('Ill: one bubble about the failed Board haul with Open haul, no second bubble', () => {
    const failedRun = { id: 109, started_at: '', run_type: 'scheduled', status: 'failed', videos_discovered: 0, videos_accepted: 0, videos_rejected: 0,
      videos_excluded: 0, videos_deferred: 0, videos_failed: 0, videos_not_yet_evaluated: 0, quota_cost: 0,
      interrupt_reason: 'diag:v1 phase=discovery operation=discover code=unknown_error', failure_reason_unavailable: true } as const
    expect(boardBubbles('ill', { failedRun, quietRoute: { number: '02', name: 'Ambient', days: 30 } })).toEqual([
      { text: 'Haul 109 failed while discovering new videos.', actions: [{ label: 'Open haul 109', to: '/runs/109' }] },
    ])
    expect(boardBubbles('ill', {})).toEqual([])
  })
})

describe('greeting and chattiness', () => {
  const at = (m: number, d: number) => new Date(2026, m - 1, d, 12)
  it('greets by holiday, then by sky', () => {
    expect(greeting({ date: at(6, 23), sky: 'day', outfit: 'midsummer', solstice: false })).toBe('Happy Midsummer!')
    expect(greeting({ date: at(12, 21), sky: 'night', outfit: 'christmas', solstice: true })).toBe(
      'Longest night of the year. From tomorrow the light comes back.',
    )
    expect(greeting({ date: at(12, 9), sky: 'morning', outfit: 'christmas', solstice: false })).toBe('Morning!')
    // Lucia day (§6.3): words only, so nothing decorative reaches a screen reader.
    for (const sky of ['morning', 'day', 'dusk', 'night'] as const)
      expect(greeting({ date: at(12, 13), sky, outfit: 'lucia', solstice: false })).toBe('Happy Lucia day!')
    expect(greeting({ date: at(12, 13), sky: 'night', outfit: null, solstice: false })).toBe('Still up?')
    expect(greeting({ date: at(12, 9), sky: 'night', outfit: null, solstice: false })).toBe('Still up?')
    // Seasonal outfits off: no holiday greeting.
    expect(greeting({ date: at(6, 23), sky: 'day', outfit: null, solstice: false })).toBe('Hi!')
  })
  it('Chatty prefixes the first bubble; Brief shows only the facts', () => {
    const b = [{ text: 'All quiet.' }, { text: 'Second.' }]
    expect(withGreeting(b, 'chatty', 'Morning!').map((x) => x.text)).toEqual(['Morning! All quiet.', 'Second.'])
    expect(withGreeting(b, 'brief', 'Morning!')).toBe(b)
    expect(withGreeting([], 'chatty', 'Morning!')).toEqual([])
  })
})
