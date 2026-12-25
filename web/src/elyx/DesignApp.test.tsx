// Synchronization guard for the Elyx design fixtures: every scenario renders
// the real Board with the state it promises. A change to the API shapes or the
// page that the fixtures no longer satisfy fails here.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { DesignApp } from './DesignApp'
import { restoreDesignRuntime } from './design-runtime'
import type { Scenario } from './fixtures'
import { setAnimationPaused } from '../yu/prefs'

afterEach(() => {
  cleanup()
  restoreDesignRuntime()
  // The app remembers proud hauls under its own key; start every test without it.
  localStorage.clear()
  sessionStorage.clear()
})

const expected: Record<Scenario, { mood: string; text: RegExp[] }> = {
  proud: { mood: 'proud', text: [/I delivered 3 videos in haul 157\./, /Route 02 · Ambient hasn't added anything in 21 days\./] },
  ready: { mood: 'ready', text: [/Route 02 · Ambient hasn't added anything in 21 days\./] },
  hauling: { mood: 'hauling', text: [/Haul 158 is on the road: Evaluating routes\./] },
  'needs-you': { mood: 'needs you', text: [/2 things went wrong and are waiting in Errors\./] },
  'needs-you-account': { mood: 'needs you', text: [/YouTube isn't accepting my access\. Can you reconnect me\?/, /^Reconnect$/] },
  'needs-you-schedule': { mood: 'needs you', text: [/I can't start scheduled hauls: this server can't load their time zone/, /^Fix the schedule$/] },
  'out-of-fuel': { mood: 'out of fuel', text: [/12 videos are in the holding bay\./] },
  'sc-101': { mood: 'out of fuel', text: [/12 videos are in the holding bay\. I'll take them after 09:00 AM\./] },
  'sc-103': { mood: 'hauling', text: [/Haul 43 is on the road: Checking duplicates\./] },
  ill: { mood: 'ill', text: [/Haul 157 failed while /] },
  stuck: { mood: 'stuck', text: [/Haul 158 stopped and I can't safely pick it up again\./, /Open haul 158/] },
  'first-run': { mood: 'ready', text: [/No hauls yet\./, /No routes yet\./] },
  offline: { mood: "can't reach the depot", text: [/Failed to load overview/] },
}

const withRoutes: Scenario[] = ['proud', 'ready', 'hauling', 'needs-you', 'needs-you-account', 'needs-you-schedule', 'out-of-fuel', 'sc-101', 'sc-103', 'ill', 'stuck']
const failureText = /could not be read|Failed to load|unavailable|Unknown/

describe('DesignApp scenarios', () => {
  it.each(Object.keys(expected) as Scenario[])('%s renders its Board state', async (scenario) => {
    render(<DesignApp scenario={scenario} date={scenario === 'sc-101' ? '2026-12-09T08:40:00Z' : undefined} />)
    const { mood, text } = expected[scenario]
    expect((await screen.findAllByText(new RegExp(`Yu · ${mood}`))).length).toBeGreaterThan(0)
    for (const t of text) expect((await screen.findAllByText(t)).length).toBeGreaterThan(0)
    if (withRoutes.includes(scenario)) {
      for (const name of ['01 New Discoveries', '02 Ambient', '03 Rotation']) {
        expect(await screen.findByRole('link', { name: new RegExp(`^${name}`) })).toBeInTheDocument()
      }
      // SC-101 has no parked route; the other states show one.
      expect(screen.queryByRole('link', { name: /^– Lo-fi Archive/ }) !== null).toBe(scenario !== 'sc-101')
    }
    if (scenario === 'proud' || scenario === 'ready') {
      expect(await screen.findByText('+2')).toBeInTheDocument()
      expect(await screen.findByText('+1')).toBeInTheDocument()
      expect(screen.queryByText(/Loading/)).toBeNull()
    }
    if (scenario !== 'offline') expect(document.body.textContent).not.toMatch(failureText)
  })

  it('fixes the clock to the date prop', async () => {
    render(<DesignApp scenario="ready" date="2026-12-24T16:00:00Z" />)
    expect(new Date().toISOString()).toBe('2026-12-24T16:00:00.000Z')
    // The Christmas board dresses for the day (no countdown on the Eve itself).
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(document.querySelector('.board-wrap--christmas')).not.toBeNull()
  })

  // SC-101 step 1 to 3 at its own date and time.
  it('sc-101 shows Christmas morning with the quota used up', async () => {
    render(<DesignApp scenario="sc-101" date="2026-12-09T08:40:00Z" />)
    expect(await screen.findByText(/Morning! I've used up today's YouTube quota\. 12 videos are in the holding bay\. I'll take them after 09:00 AM\./)).toBeInTheDocument()
    const ambient = await screen.findByRole('link', { name: /^02 Ambient/ })
    expect(ambient.closest('tr')?.textContent).toContain('▲ NOTHING IN 14 DAYS')
    // At 14 days the board warns, but Yu stays quiet: the bubble needs more than 14.
    expect(screen.queryByText(/hasn't added anything/)).toBeNull()
    expect(screen.getAllByText(/Haul 42/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/15 days to Christmas Eve/).length).toBeGreaterThan(0)
    expect(screen.getByText('◷ AFTER 09:00 AM')).toBeInTheDocument()
    expect(document.querySelector('.board-wrap--christmas')).not.toBeNull()
  })

  // Lively proud shows confetti on every render of the state, not only the
  // first: the app remembers the burst under its own key (useConfettiOnce),
  // so this fails if that key and the shim's copy differ.
  it('shows the proud confetti again on a second render', async () => {
    for (let i = 0; i < 2; i++) {
      render(<DesignApp scenario="proud" motion="lively" />)
      expect(await screen.findByTestId('board-confetti')).toBeInTheDocument()
      cleanup()
    }
  })

  // board.elyx stillState: SC-103 step 1 (a running haul at Christmas, Lively under reduced motion).
  it('sc-103 hauls at Christmas with motion held still', async () => {
    render(<DesignApp scenario="sc-103" date="2026-12-16T11:00:00Z" motion="lively" reducedMotion />)
    expect((await screen.findAllByText(/Yu · hauling/)).length).toBeGreaterThan(0)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(within(stage()).queryByRole('button', { name: 'Pause animation' })).toBeNull()
    expect(document.querySelector('.board-wrap--christmas')).not.toBeNull()
  })

  // board.elyx illDesktop: SC-104 at night, after the haul failed at 00:41.
  it('sc-104 is ill at night without the late-night greeting', async () => {
    render(<DesignApp scenario="ill" date="2026-12-10T00:50:00Z" />)
    expect((await screen.findAllByText(/Haul 157 failed while discovering new videos\./)).length).toBeGreaterThan(0)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(document.querySelector('[data-sky]')?.getAttribute('data-sky')).toBe('night')
    expect(document.body.textContent).not.toMatch(/Still up\?/)
    // The failed haul ran 00:35-00:41 and quota resets at the coming 08:00.
    expect(screen.getAllByText(/12:35 AM–12:41 AM/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Resets at 12\/10\/2026, 8:00:00 AM/)).toBeInTheDocument()
  })

  // The UTC design clock: local-time reads are UTC wherever the render runs.
  it('reads local time as UTC', async () => {
    render(<DesignApp scenario="ready" date="2026-12-09T07:40:00Z" />)
    const now = new Date()
    expect([now.getHours(), now.getMinutes(), now.getDate(), now.getTimezoneOffset()]).toEqual([7, 40, 9, 0])
    expect(new Date(2026, 11, 9).toISOString()).toBe('2026-12-09T00:00:00.000Z')
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    // December mornings start at 08:15, so 07:40 is still night (sky.ts).
    expect(document.querySelector('[data-sky]')?.getAttribute('data-sky')).toBe('night')
  })

  // Look, motion and the proud memory reach the app only through the app's
  // own localStorage keys; these fail if design-runtime.ts copies drift.
  const stage = () => screen.getByRole('region', { name: "Yu's summary" })

  it('draws the look the look prop asks for', async () => {
    render(<DesignApp scenario="ready" look="classic" />)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(stage().querySelector('[data-look]')?.getAttribute('data-look')).toBe('classic')
    cleanup()
    render(<DesignApp scenario="ready" look="tv-cart" />)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(stage().querySelector('[data-look]')?.getAttribute('data-look')).toBe('tv-cart')
  })

  it.each([
    { props: { motion: 'cozy' as const }, pause: true },
    { props: { motion: 'still' as const }, pause: false },
    { props: { motion: 'lively' as const, reducedMotion: true }, pause: false },
  ])('motion $props shows Pause: $pause', async ({ props, pause }) => {
    render(<DesignApp scenario="ready" {...props} />)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(within(stage()).queryByRole('button', { name: 'Pause animation' }) !== null).toBe(pause)
  })

  // Pause lasts a browser session, so an earlier render or visit must not
  // turn the motion prop's Cozy into Still. Paused through the app's own
  // setter, so this fails if the app's Pause key and the shim's copy differ.
  it('ignores a Pause left in the session', async () => {
    setAnimationPaused(true)
    render(<DesignApp scenario="ready" motion="cozy" />)
    await screen.findByRole('link', { name: /^01 New Discoveries/ })
    expect(within(stage()).getByRole('button', { name: 'Pause animation' })).toHaveAttribute('aria-pressed', 'false')
  })
})
