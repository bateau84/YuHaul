// Exercise the props and links saved in the design, not another copy of the fixtures.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { Overview } from '../api/overview'
import type { Run } from '../types'
import { DesignApp, type DesignAppProps } from './DesignApp'
import { restoreDesignRuntime } from './design-runtime'
import { answer, type Scenario } from './fixtures'

const root = resolve(import.meta.dirname, '../../..')
const sheet = readFileSync(resolve(root, 'docs/design/elyx/board.elyx'), 'utf8')

// The Board uses direct DesignApp frames with flat string/boolean props and metadata.
// A new spelling (including indirect instances) needs its own qualification.
function fields(body: string, key: string) {
  const value = body.match(new RegExp(key + ':\\s*(\\{[^{}]*\\})'))?.[1]
  if (!value) throw new Error('Missing ' + key)
  return JSON.parse(value.replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/:\s*\.(true|false)/g, ':$1'))
}

const frames = [...sheet.matchAll(/(?:^@with-context\(([^\n]+)\)\n)?^(\w+) = frame : app\.DesignApp \{([\s\S]*?)^\}/gm)].map(([, context, name, body]) => ({
  name, context, meta: fields(body, 'meta'), props: fields(body, 'props') as DesignAppProps & { scenario: Scenario; date: string },
}))
const scenarios = {
  proudDesktop: 'proud', readyDesktop: 'ready', haulingDesktop: 'hauling', needsYouDesktop: 'needs-you',
  outOfFuelDesktop: 'out-of-fuel', illDesktop: 'ill', firstRunDesktop: 'first-run', offlineDesktop: 'offline',
  proudPhone: 'proud', needsYouPhone: 'needs-you', outOfFuelPhone: 'out-of-fuel', offlinePhone: 'offline',
  stuckPhone: 'stuck', needsAccountPhone: 'needs-you-account', needsSchedulePhone: 'needs-you-schedule',
  christmasMorningState: 'sc-101', christmasEveState: 'ready', nightState: 'ready', classicState: 'proud',
  stillState: 'sc-103', darkState: 'proud',
} satisfies Record<string, Scenario>

const links: Record<string, string> = {
  christmasMorningState: 'docs/design/scenarios/sc-101-christmas-morning-out-of-quota.md',
  stillState: 'docs/design/scenarios/sc-103-reduced-motion-and-screen-reader.md',
  illDesktop: 'docs/design/scenarios/sc-104-a-failed-haul-makes-yu-ill.md',
}

it('keeps the Board inventory and its direct render targets in sync', () => {
  expect(frames.map(f => f.name).sort()).toEqual(Object.keys(scenarios).sort())
  expect(sheet.match(/= frame :/g)).toHaveLength(frames.length)
  const spec = readFileSync(resolve(root, 'docs/design/design-spec/depot-board-redesign.md'), 'utf8')
  expect(spec).toContain('### 9.1 Board (`/`)')
})

it.each(frames)('$name links to the intended scenario and has coherent schedule and quota data', async ({ name, context, props, meta }) => {
  expect(context).toBe(name === 'darkState' ? 'appearance = "dark"' : undefined)
  expect(props.path).toBe('/')
  expect(props.look).toBe(name === 'classicState' ? 'classic' : 'tv-cart')
  expect(Boolean(props.fullPage)).toBe(name.endsWith('Desktop'))
  expect(props.scenario).toBe(scenarios[name as keyof typeof scenarios])
  expect(meta.code).toBe('web/src/views/Overview.tsx#Overview')
  expect(meta.spec).toBe('docs/design/design-spec/depot-board-redesign.md#91-board-')
  expect(meta.scenario).toBe(links[name])
  if (links[name]) expect(readFileSync(resolve(root, meta.scenario), 'utf8')).toContain('type: scenario')
  if (name === 'christmasMorningState') expect(props.date).toBe('2026-12-09T08:40:00Z')
  if (name === 'illDesktop') expect(props.date).toBe('2026-12-10T00:50:00Z')
  if (name === 'nightState') expect(props.date).toBe('2026-11-18T22:30:00Z')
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
})

afterEach(() => {
  cleanup()
  restoreDesignRuntime()
})

it.each([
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
  if (name === 'christmasMorningState') await screen.findAllByText(/15 days to Christmas Eve/)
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
