// Exercise the props and links saved in the design, not another copy of the fixtures.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { Overview } from '../api/overview'
import type { Run } from '../types'
import { DesignApp } from './DesignApp'
import { restoreDesignRuntime } from './design-runtime'
import { answer, type Scenario } from './fixtures'
import { frames, root, sheet } from '../../test/board-layout/sheet'

const scenarios = {
  proudDesktop: 'proud', readyDesktop: 'ready', haulingDesktop: 'hauling', needsYouDesktop: 'needs-you',
  outOfFuelDesktop: 'out-of-fuel', illDesktop: 'ill', firstRunDesktop: 'first-run', offlineDesktop: 'offline',
  proudPhone: 'proud', needsYouPhone: 'needs-you', outOfFuelPhone: 'out-of-fuel', offlinePhone: 'offline',
  stuckPhone: 'stuck', needsAccountPhone: 'needs-you-account', needsSchedulePhone: 'needs-you-schedule',
  christmasMorningState: 'sc-101', christmasEveState: 'ready', nightState: 'ready', classicState: 'proud',
  stillState: 'sc-103', darkState: 'proud',
} satisfies Record<string, Scenario>

const clocks: Record<string, string> = {
  christmasMorningState: '2026-12-09T08:40:00Z',
  christmasEveState: '2026-12-24T15:30:00Z',
  illDesktop: '2026-12-10T00:50:00Z',
  nightState: '2026-11-18T22:30:00Z',
  stillState: '2026-12-16T11:00:00Z',
}

const links: Partial<Record<Scenario, string>> = {
  'sc-101': 'docs/design/scenarios/sc-101-christmas-morning-out-of-quota.md',
  'sc-103': 'docs/design/scenarios/sc-103-reduced-motion-and-screen-reader.md',
  ill: 'docs/design/scenarios/sc-104-a-failed-haul-makes-yu-ill.md',
}

function checkRenderTargets(source: string) {
  const imports = [...source.matchAll(/^\s*import\s+"([^"]+)"\s+as\s+app\b/gm)]
  expect(imports.map(([, path]) => path)).toEqual(['../../../web/src/elyx/DesignApp.tsx'])
  // Count even compact or indirect declarations that the direct-frame reader skips.
  expect(source.match(/=\s*frame\s*:/g)).toHaveLength(frames.length)
}

it('keeps the Board inventory and its direct render targets in sync', () => {
  expect(frames.map(f => f.name).sort()).toEqual(Object.keys(scenarios).sort())
  checkRenderTargets(sheet)
  const spec = readFileSync(resolve(root, 'docs/design/design-spec/depot-board-redesign.md'), 'utf8')
  expect(spec).toContain('### 9.1 Board (`/`)')
})

it('rejects an unexamined instance that inherits the illness link for a ready state', () => {
  const override = 'recovered = frame:illDesktop { props: {scenario: "ready"} }'
  expect(() => checkRenderTargets(sheet + '\n' + override)).toThrow()
})

function checkScenarioLink(scenario: Scenario, linked?: string) {
  expect(linked).toBe(links[scenario])
  if (linked) expect(readFileSync(resolve(root, linked), 'utf8')).toContain('type: scenario')
}

it('rejects a resolved Ready state that still claims to illustrate SC-104, even at the same frame count', () => {
  const ill = frames.find(f => f.name === 'illDesktop')!
  expect(() => checkScenarioLink('ready', ill.meta.scenario)).toThrow()
})

it('keeps the Proud delivery note consistent with the haul it describes', async () => {
  const { props } = frames.find(f => f.name === 'proudDesktop')!
  const { last_run } = await answer(props.scenario, new Date(props.date), '/api/overview').json() as Overview
  const note = sheet.match(/^  proudDesktopNote = text .*?contents: "([^"]+)"/m)?.[1]
  expect(note).toContain(`delivered ${last_run!.videos_accepted} videos`)
})

it.each(frames)('$name links to the intended scenario and has coherent schedule and quota data', async ({ name, context, props, meta, width, height }) => {
  const desktop = name.endsWith('Desktop')
  expect([width, height]).toEqual(desktop ? [1280, 1600] : [360, 740])
  expect(props.date).toBe(clocks[name] ?? '2026-11-18T11:00:00Z')
  expect(props.motion).toBe(name === 'stillState' ? 'lively' : 'cozy')
  expect(props.reducedMotion).toBe(name === 'stillState')
  expect(context).toBe(name === 'darkState' ? 'appearance = "dark"' : undefined)
  expect(props.path).toBe('/')
  expect(props.look).toBe(name === 'classicState' ? 'classic' : 'tv-cart')
  expect(Boolean(props.fullPage)).toBe(desktop)
  checkScenarioLink(props.scenario, meta.scenario)
  expect(props.scenario).toBe(scenarios[name as keyof typeof scenarios])
  expect(meta.code).toBe('web/src/views/Overview.tsx#Overview')
  expect(meta.spec).toBe('docs/design/design-spec/depot-board-redesign.md#91-board-')
  const now = new Date(props.date)
  expect(Number.isFinite(now.getTime())).toBe(true)
  const response = answer(props.scenario, now, '/api/overview')
  if (props.scenario === 'offline') {
    expect(response.status).toBe(503)
    return
  }
  const { schedule_status, quota } = await response.json() as Overview
  if (schedule_status?.state === 'on') expect(Date.parse(schedule_status.next_run_at!)).toBeGreaterThan(now.getTime())
  const reset = Date.parse(quota.reset_at!)
  expect(reset).toBeGreaterThan(now.getTime())
  expect(reset - now.getTime()).toBeLessThanOrEqual(86_400_000)
  const { runs } = await answer(props.scenario, now, '/api/runs').json() as { runs: Run[] }
  let spent = 0
  for (const run of runs) {
    const start = Date.parse(run.started_at)
    expect(start).toBeLessThanOrEqual(now.getTime())
    if (run.completed_at) {
      expect(Date.parse(run.completed_at)).toBeLessThanOrEqual(now.getTime())
      expect(run.duration_seconds).toBe((Date.parse(run.completed_at) - start) / 1000)
    } else {
      expect(run.status).toBe('running')
      expect(run.duration_seconds).toBeUndefined()
    }
    if (start >= reset - 86_400_000) spent += run.quota_cost
  }
  expect(quota.consumed_today).toBe(spent)
  expect(quota.remaining).toBe(quota.daily_limit - spent)
  if (props.scenario === 'out-of-fuel' || props.scenario === 'sc-101') expect(quota.remaining).toBe(0)
})

const phone = frames.find(f => f.name === 'outOfFuelPhone')!.props
const morning = '2026-11-18T08:40:00Z'

it.each([
  ['2026-11-18T05:59:59Z', '2026-11-18T08:00:00Z'],
  ['2026-11-18T07:59:59Z', '2026-11-18T08:00:00Z'],
  ['2026-11-18T08:21:00Z', '2026-11-19T08:00:00Z'],
  [morning, '2026-11-19T08:00:00Z'],
  ['2026-11-18T11:00:00Z', '2026-11-19T08:00:00Z'],
] as const)('outOfFuelPhone charges a completed haul to the current quota day at %s', async (date, reset) => {
  const duration = 21 * 60
  const now = new Date(date)
  const overview = await answer(phone.scenario, now, '/api/overview').json() as Overview
  const { runs } = await answer(phone.scenario, now, '/api/runs').json() as { runs: Run[] }
  expect(overview.quota).toEqual({
    daily_limit: 10000, consumed_today: 10000, remaining: 0, reset_at: new Date(reset).toISOString(),
  })
  expect(overview.deferred_count).toBe(12)
  expect(runs).toEqual([overview.last_run])
  const [run] = runs
  expect(run).toMatchObject({ id: 157, status: 'completed', quota_cost: 10000, videos_deferred: 12, duration_seconds: duration })
  const start = Date.parse(run.started_at)
  const end = Date.parse(run.completed_at!)
  expect(start).toBeGreaterThanOrEqual(Date.parse(reset) - 86_400_000)
  expect(end).toBeLessThanOrEqual(now.getTime())
  expect(end - start).toBe(duration * 1000)
  if (date === '2026-11-18T07:59:59Z') expect(run.started_at).toBe('2026-11-18T05:30:00.000Z')
  if (date === '2026-11-18T11:00:00Z') expect(run.started_at).toBe('2026-11-18T08:30:00.000Z')
})

afterEach(() => {
  cleanup()
  restoreDesignRuntime()
})

it('keeps Yu asleep and the Holding bay waiting for reset on the 08:40 phone', async () => {
  render(<DesignApp {...phone} date={morning} />)
  const holding = await screen.findByRole('link', { name: 'Holding bay (deferred)' })
  expect(Date.now()).toBe(Date.parse(morning))
  expect(holding).toHaveAttribute('href', '/errors?tab=deferred')
  expect(holding.closest('tr')).toHaveTextContent('12◷ AFTER 08:00 AM')
  const stage = screen.getByRole('region', { name: "Yu's summary" })
  expect(stage).toHaveTextContent('Yu · out of fuel')
  expect(stage.querySelector('[data-face="out-of-fuel"]')).toBeInTheDocument()
  expect(stage).toHaveTextContent("Morning! I've used up today's YouTube quota. 12 videos are in the holding bay. I'll take them after 08:00 AM.")
})

it.each([
  ['outOfFuelPhone', 'out of fuel', /12 videos.*08:00 AM/],
  ['outOfFuelDesktop', 'out of fuel', /12 videos.*08:00 AM/],
  ['christmasMorningState', 'out of fuel', /Morning!.*12 videos.*09:00 AM/],
  ['stillState', 'hauling', /Haul 43 is on the road: Checking duplicates/],
  ['illDesktop', 'ill', /failed while discovering new videos/],
  ['nightState', 'ready', /Next haul tomorrow at/],
  ['haulingDesktop', 'hauling', /Haul 158 is on the road: Evaluating routes/],
] as const)('%s renders the linked Board state', async (name, mood, text) => {
  const { props } = frames.find(f => f.name === name)!
  render(<DesignApp {...props} />)
  await screen.findAllByText(new RegExp('Yu · ' + mood))
  await screen.findAllByText(text)
  if (name === 'christmasMorningState') {
    await screen.findAllByText(/15 days to Christmas Eve/)
    const ambient = await screen.findByRole('link', { name: /^02 Ambient/ })
    expect(ambient.closest('tr')).toHaveTextContent('▲ NOTHING IN 14 DAYS')
  }
  if (name === 'stillState') {
    expect(props).toMatchObject({ motion: 'lively', reducedMotion: true })
    expect(document.querySelector('.board-wrap--christmas')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Pause animation' })).toBeNull()
  }
  if (mood === 'hauling') {
    const id = name === 'stillState' ? 43 : 158
    expect(await screen.findByRole('button', { name: 'Stop haul ' + id })).toBeInTheDocument()
  }
})
