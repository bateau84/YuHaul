import { beforeEach, describe, expect, it } from 'vitest'
import { markProudShown, moodInputFromOverview, moodLabels, proudNotYetShown, selectMood, type MoodInput } from './mood'

describe('selectMood (design §6.2 priority)', () => {
  const all: MoodInput = {
    offline: true,
    accountNeedsYou: true,
    errorCount: 2,
    latestRunEndable: true,
    resumeUnavailable: true,
    productionRunExecuting: true,
    quotaRemaining: 0,
    proudEligible: true,
  }
  it('takes the highest-priority true condition', () => {
    expect(selectMood(all)).toBe('offline')
    expect(selectMood({ ...all, offline: false })).toBe('needs-you')
    expect(selectMood({ ...all, offline: false, accountNeedsYou: false })).toBe('needs-you')
    const calm = { ...all, offline: false, accountNeedsYou: false, errorCount: 0 }
    expect(selectMood(calm)).toBe('stuck')
    expect(selectMood({ ...calm, latestRunEndable: false })).toBe('stuck')
    const moving = { ...calm, latestRunEndable: false, resumeUnavailable: false }
    expect(selectMood(moving)).toBe('hauling')
    expect(selectMood({ ...moving, productionRunExecuting: false })).toBe('out-of-fuel')
    expect(selectMood({ ...moving, productionRunExecuting: false, quotaRemaining: 5 })).toBe('proud')
    expect(selectMood({})).toBe('ready')
  })

  describe('Ill (2026-12-11): the failed haul a page is about', () => {
    const ill = { haulFailed: true }
    it.each([
      ['offline', { offline: true }],
      ['needs-you', { accountNeedsYou: true }],
      ['needs-you', { errorCount: 3 }],
      ['stuck', { latestRunEndable: true }],
      ['stuck', { resumeUnavailable: true }],
      ['hauling', { productionRunExecuting: true }],
    ] as const)('%s wins over Ill', (mood, over) => {
      expect(selectMood({ ...ill, ...over })).toBe(mood)
    })
    it.each([
      ['out of fuel', { quotaRemaining: 0 }],
      ['proud', { proudEligible: true }],
      ['ready', {}],
    ] as const)('Ill wins over %s', (_name, over) => {
      expect(selectMood({ ...ill, ...over })).toBe('ill')
    })
    it('has the label "ill"', () => expect(moodLabels.ill).toBe('ill'))
  })

  it('needs you only for a usable-account problem or errors > 0', () => {
    expect(selectMood({ errorCount: 0 })).toBe('ready')
    expect(selectMood({ errorCount: 1 })).toBe('needs-you')
    expect(selectMood({ accountNeedsYou: true })).toBe('needs-you')
  })

  it('night never means asleep: mood has no time input and only quota 0 closes the eyes', () => {
    // selectMood takes no clock; the only path to out-of-fuel is quota 0.
    expect(selectMood({ quotaRemaining: 1 })).toBe('ready')
    expect(selectMood({ quotaRemaining: undefined })).toBe('ready')
    expect(selectMood({ quotaRemaining: 0 })).toBe('out-of-fuel')
  })

  it('labels every mood', () => {
    expect(moodLabels['out-of-fuel']).toBe('out of fuel')
    expect(moodLabels.offline).toBe("can't reach the depot")
  })
})

describe('moodInputFromOverview', () => {
  const base = { quota: { remaining: 10 }, error_count: 0 }
  it('an endable running haul is stuck, not hauling', () => {
    const m = moodInputFromOverview({ ...base, last_run: { status: 'running', endable: true, run_type: 'scheduled' } })
    expect(selectMood(m)).toBe('stuck')
  })
  it('a running production haul is hauling; a running test drive is not', () => {
    expect(selectMood(moodInputFromOverview({ ...base, last_run: { status: 'running', run_type: 'manual' } }))).toBe('hauling')
    expect(selectMood(moodInputFromOverview({ ...base, last_run: { status: 'running', run_type: 'dry_run' } }))).toBe('ready')
  })
  it('quota 0 is out of fuel', () => {
    expect(selectMood(moodInputFromOverview({ ...base, quota: { remaining: 0 }, last_run: null }))).toBe('out-of-fuel')
  })
})

describe('proud marker', () => {
  beforeEach(() => localStorage.clear())
  it('remembers the latest haul shown as proud', () => {
    expect(proudNotYetShown(42)).toBe(true)
    markProudShown(42)
    expect(proudNotYetShown(42)).toBe(false)
    expect(proudNotYetShown(43)).toBe(true)
  })
})
