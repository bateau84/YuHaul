import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { YuStage } from '../components/ui'
import { Yu } from './Yu'
import { YuLooksSettings } from './YuLooksSettings'
import { todaysLook } from './wardrobe'
import { propBoxes } from './stageLayout'
import { moods } from './mood'
import { outfits } from './calendar'
import { defaultYuPrefs, setYuPrefs } from './prefs'
import { DepotContext, type DepotState } from './depot'
import type { Overview } from '../api/overview'

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion: reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

const renderStage = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)
const stage = () => screen.getByRole('region', { name: "Yu's summary" })

beforeEach(() => {
  localStorage.clear()
  setYuPrefs(defaultYuPrefs)
  localStorage.clear()
  sessionStorage.clear()
  mockReducedMotion(false)
})

afterEach(() => {
  vi.useRealTimers()
  // @ts-expect-error jsdom has no matchMedia by default
  delete window.matchMedia
})

describe('YuStage text and semantics (design §6.2, §6.3, §11.1)', () => {
  it('shows the mood as visible text, the bubbles as plain text, and hides the drawing', () => {
    renderStage(<YuStage mood="out-of-fuel" bubbles={[{ text: 'I used up the quota.' }]} greet={false} />)
    const region = stage()
    expect(within(region).getByText('Yu · out of fuel')).toBeInTheDocument()
    expect(within(region).getByText('I used up the quota.')).toBeInTheDocument()
    for (const svg of region.querySelectorAll('svg')) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(region.querySelector('.yu-scene')).toHaveAttribute('aria-hidden', 'true')
    // Not a live region: the views announce their own status changes.
    expect(region.querySelector('[aria-live],[role="status"],[role="alert"]')).toBeNull()
  })

  it('the only focusable elements are reply buttons and Pause animation', () => {
    renderStage(<YuStage mood="needs-you" bubbles={[{ text: 'x', actions: [{ label: 'Open errors', to: '/errors' }] }]} />)
    const focusable = stage().querySelectorAll('a[href],button,input,select,[tabindex]')
    expect([...focusable].map((e) => e.getAttribute('aria-label') ?? e.textContent)).toEqual(['Pause animation', 'Open errors'])
  })

  it('with no mood and no depot state, Yu claims no state', () => {
    renderStage(<YuStage />)
    expect(within(stage()).getByText('Yu')).toBeInTheDocument()
  })

  it('Chatty adds a greeting in front of the first bubble; Brief does not', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // December mornings start at 08:15 (§6.5 table).
    vi.setSystemTime(new Date(2026, 11, 9, 8, 40))
    const { unmount } = renderStage(<YuStage mood="ready" bubbles={[{ text: 'All quiet.' }]} />)
    expect(within(stage()).getByText('Morning! All quiet.')).toBeInTheDocument()
    unmount()
    setYuPrefs({ chattiness: 'brief' })
    renderStage(<YuStage mood="ready" bubbles={[{ text: 'All quiet.' }]} />)
    expect(within(stage()).getByText('All quiet.')).toBeInTheDocument()
  })
})

describe('outfit and sky layers (design §6.4, §6.5)', () => {
  it.each([
    [23, true, false],
    [24, true, true],
    [25, true, true],
    [26, true, false],
    [24, false, false],
    [25, false, false],
  ])('shows the Santa scene on December %i with seasonal outfits %s: %s', (day, seasonalOutfits, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, day, 12))
    setYuPrefs({ seasonalOutfits })
    renderStage(<YuStage mood="ready" />)
    expect(stage().querySelector('[data-santa-reindeer]') !== null).toBe(expected)
    expect(stage().classList.contains('yu-stage--santa')).toBe(expected)
    if (expected) {
      expect(stage().querySelector('svg.yu')).toHaveAttribute('data-outfit', 'santa')
      expect(stage().querySelector('[data-extra="tree"]')).not.toBeNull()
      expect(stage().querySelector('[data-santa-reindeer] svg')).toHaveAttribute('data-pose', 'parked')
    }
  })

  it('uses the hauling reindeer pose and honors wardrobe previews on Christmas', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 24, 12))
    const { rerender } = renderStage(<YuStage mood="hauling" />)
    expect(stage().querySelectorAll('[data-santa-reindeer]')).toHaveLength(1)
    expect(stage().querySelector('[data-santa-reindeer] svg')).toHaveAttribute('data-pose', 'hauling')
    rerender(<MemoryRouter><YuStage mood="hauling" previewOutfit="christmas" /></MemoryRouter>)
    expect(stage().querySelector('svg.yu')).toHaveAttribute('data-outfit', 'christmas')
    expect(stage().querySelector('[data-santa-reindeer]')).toBeNull()
  })

  it('dresses for the date and paints the sky from the clock', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 23, 10))
    renderStage(<YuStage mood="ready" />)
    const svg = stage().querySelector('svg.yu')!
    expect(svg).toHaveAttribute('data-outfit', 'christmas')
    expect(stage().querySelector('.yu-scene')).toHaveAttribute('data-sky', 'night')
  })

  it.each([
    ['tv-cart', '[data-screen-glow]'],
    ['classic', '[data-headlights]'],
  ] as const)('night never means asleep (%s): the screen glows or the headlights are on, Ready face kept', (look, light) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 23, 10))
    setYuPrefs({ look })
    renderStage(<YuStage mood="ready" />)
    const svg = stage().querySelector('svg.yu')!
    expect(svg).toHaveAttribute('data-mood', 'ready')
    expect(svg.querySelector('[data-face="ready"]')).not.toBeNull()
    expect(svg.querySelector('[data-face="out-of-fuel"]')).toBeNull()
    expect(svg.querySelector(light)).not.toBeNull()
  })

  it('uses the light-night sky on a June night', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 23, 23, 50))
    renderStage(<YuStage mood="ready" />)
    expect(stage().querySelector('.yu-scene')).toHaveAttribute('data-sky', 'light-night')
    expect(stage().querySelector('.yu-star')).toBeNull()
  })

  it('Seasonal outfits off removes the outfit and the scene extras; Time-of-day sky off keeps it day', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 23, 10))
    setYuPrefs({ seasonalOutfits: false, timeOfDaySky: false })
    renderStage(<YuStage mood="ready" />)
    expect(stage().querySelector('svg.yu')).toHaveAttribute('data-outfit', 'none')
    expect(stage().querySelector('[data-extra]')).toBeNull()
    expect(stage().querySelector('.yu-particle')).toBeNull()
    expect(stage().querySelector('.yu-scene')).toHaveAttribute('data-sky', 'day')
  })

  it('every mood renders with every outfit and prop', () => {
    for (const mood of moods) {
      const { container, unmount } = render(<Yu mood={mood} outfit="christmas" prop="clipboard" sky={{ sky: 'night', lightNight: false }} roofLights />)
      expect(container.querySelector(`[data-face="${mood}"]`)).not.toBeNull()
      unmount()
    }
  })
})

describe('motion (design §8, §11.4)', () => {
  const animatedNodes = () => stage().querySelectorAll('.yu--animated, .yu-scene--animated')

  it('Cozy animates by default', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0))
    renderStage(<YuStage mood="ready" />)
    expect(stage()).toHaveAttribute('data-motion', 'cozy')
    expect(animatedNodes().length).toBe(2)
    expect(stage().querySelectorAll('.yu-particle').length).toBeLessThanOrEqual(8)
  })

  it('prefers-reduced-motion forces Still whatever the setting: nothing animates', () => {
    mockReducedMotion(true)
    setYuPrefs({ motion: 'lively' })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 30, 23, 0)) // New Year: confetti in Lively
    renderStage(<YuStage mood="hauling" />)
    expect(stage()).toHaveAttribute('data-motion', 'still')
    expect(animatedNodes()).toHaveLength(0)
    expect(stage().querySelector('.yu-particle, [data-extra]')).toBeNull()
    // Nothing to pause: the button is not offered.
    expect(within(stage()).queryByRole('button', { name: /animation/ })).toBeNull()
  })

  it('the Still setting animates nothing', () => {
    setYuPrefs({ motion: 'still' })
    renderStage(<YuStage mood="proud" />)
    expect(animatedNodes()).toHaveLength(0)
  })

  it('Pause animation switches to Still for this browser session', () => {
    renderStage(<YuStage mood="ready" />)
    const pause = within(stage()).getByRole('button', { name: 'Pause animation' })
    expect(pause).toHaveAttribute('aria-pressed', 'false')
    act(() => fireEvent.click(pause))
    // One stable name; the pressed state says it is paused (decision by General).
    const play = within(stage()).getByRole('button', { name: 'Pause animation' })
    expect(play).toHaveAttribute('aria-pressed', 'true')
    expect(stage()).toHaveAttribute('data-motion', 'still')
    expect(animatedNodes()).toHaveLength(0)
    expect(sessionStorage.getItem('yuhaul.yu-paused')).toBe('1')
    expect(localStorage.getItem('yuhaul.yu-looks')).toBeNull()
  })

  // Decision by General: a small icon-only toggle, ⏸ while animating and ▶
  // while paused, with a visible tooltip carrying its name.
  it('the toggle is an icon with a visible tooltip, not a text label', () => {
    renderStage(<YuStage mood="ready" />)
    const toggle = within(stage()).getByRole('button', { name: 'Pause animation' })
    const icon = toggle.querySelector('svg')!
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(icon).toHaveAttribute('data-icon', 'pause')
    const tip = toggle.querySelector('.yu-stage__tip')!
    expect(tip).toHaveTextContent('Pause animation')
    expect(tip).toHaveAttribute('aria-hidden', 'true')
    // No visible text beside the icon apart from the tooltip.
    expect([...toggle.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())).toHaveLength(0)
    act(() => fireEvent.click(toggle))
    expect(toggle.querySelector('svg')).toHaveAttribute('data-icon', 'play')
  })

  it('Escape hides the tooltip until the pointer or focus leaves (WCAG 1.4.13)', () => {
    renderStage(<YuStage mood="ready" />)
    const toggle = within(stage()).getByRole('button', { name: 'Pause animation' })
    fireEvent.focus(toggle)
    fireEvent.keyDown(toggle, { key: 'Escape' })
    expect(toggle).toHaveAttribute('data-tip', 'dismissed')
    fireEvent.blur(toggle)
    expect(toggle).not.toHaveAttribute('data-tip')
  })

  it('Escape anywhere hides a hover-shown tooltip until the pointer leaves (WCAG 1.4.13)', () => {
    renderStage(<YuStage mood="ready" />)
    const toggle = within(stage()).getByRole('button', { name: 'Pause animation' })
    fireEvent.mouseEnter(toggle)
    // Focus is elsewhere: the key reaches the document, not the button.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(toggle).toHaveAttribute('data-tip', 'dismissed')
    fireEvent.mouseLeave(toggle)
    expect(toggle).not.toHaveAttribute('data-tip')
    // Without hover or focus, Escape is none of the tooltip's business.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(toggle).not.toHaveAttribute('data-tip')
  })

  it('every animation is gated on the animated class, and no cycle is under 1.2 s', () => {
    const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
    const rules = [...css.matchAll(/([^{}]+)\{[^{}]*?animation:\s*([\w-]+)\s+([\d.]+)s([^;]*)/g)]
    expect(rules.length).toBeGreaterThan(10)
    for (const [, selector, name, seconds, rest] of rules) {
      expect(selector).toMatch(/\.yu--animated|\.yu-scene--animated/)
      // Lively's flourishes play once (§8); they are movements, not cycles.
      if (name.startsWith('yu-flourish-')) {
        expect(rest.trim().split(/\s+/)).toContain('1')
        continue
      }
      expect(Number(seconds)).toBeGreaterThanOrEqual(1.2)
    }
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/)
  })
})

describe('Settings → Yu & looks (design §9.5)', () => {
  it('stores each choice in this browser and applies it at once', () => {
    render(
      <MemoryRouter>
        <YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} />
        <YuStage mood="ready" />
      </MemoryRouter>,
    )
    const seasonal = screen.getByRole('switch', { name: 'Seasonal outfits' })
    expect(seasonal).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(seasonal)
    expect(seasonal).toHaveAttribute('aria-checked', 'false')
    expect(JSON.parse(localStorage.getItem('yuhaul.yu-looks')!)).toMatchObject({ seasonalOutfits: false })

    const motion = screen.getByRole('group', { name: 'Motion' })
    expect(within(motion).getByRole('radio', { name: 'Cozy' })).toBeChecked()
    fireEvent.click(within(motion).getByRole('radio', { name: 'Still' }))
    expect(within(motion).getByRole('radio', { name: 'Still' })).toBeChecked()
    expect(screen.getByRole('region', { name: "Yu's summary" })).toHaveAttribute('data-motion', 'still')

    fireEvent.click(within(screen.getByRole('group', { name: "Yu's chattiness" })).getByRole('radio', { name: 'Brief' }))
    expect(JSON.parse(localStorage.getItem('yuhaul.yu-looks')!)).toMatchObject({ motion: 'still', chattiness: 'brief' })
  })

  it('says when the system reduced-motion setting is in effect (SC-103 step 4)', () => {
    setYuPrefs({ motion: 'lively' })
    mockReducedMotion(true)
    const { unmount } = render(<MemoryRouter><YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} /></MemoryRouter>)
    const motion = screen.getByRole('group', { name: 'Motion' })
    expect(within(motion).getByRole('radio', { name: 'Lively' })).toBeChecked()
    expect(motion).toHaveAccessibleDescription("Your device's reduced-motion setting is on, so Yu stays still whatever you choose here.")
    unmount()
    mockReducedMotion(false)
    render(<MemoryRouter><YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} /></MemoryRouter>)
    expect(screen.queryByText(/reduced-motion setting is on/)).toBeNull()
  })
  // The wardrobe preview on the page's one stage: SettingsView.test.tsx.
})

// On pages without their own mood, the depot decides the mood and Yu's first
// bubble says why (§6.2, §6.3, §7): the bubble always matches the mood.
describe('YuStage depot mood on other pages', () => {
  const depot = (over: Partial<Overview> = {}): Overview => ({
    last_run: null, runs_today: 0, error_count: 0, deferred_count: 0,
    quota: { daily_limit: 100, consumed_today: 10, remaining: 90 }, ...over,
  })
  const withDepot = (state: DepotState, ui: React.ReactElement) =>
    render(<MemoryRouter><DepotContext.Provider value={state}>{ui}</DepotContext.Provider></MemoryRouter>)
  const bubbles = () => [...stage().querySelectorAll('.ui-bubble__text')].map((b) => b.textContent)

  it('needs you for errors: leads with the errors sentence and an Open errors button', () => {
    withDepot({ overview: depot({ error_count: 2 }), account: null }, <YuStage prop="clipboard" greet={false} bubbles={[{ text: 'You have 3 routes.' }]} />)
    expect(within(stage()).getByText('Yu · needs you', { selector: 'p' })).toBeInTheDocument()
    expect(bubbles()).toEqual(['2 things went wrong and are waiting in Errors.', 'You have 3 routes.'])
    expect(within(stage()).getByRole('link', { name: 'Open errors' })).toHaveAttribute('href', '/errors')
  })

  it('asks to connect an account that was never connected, and to reconnect one that needs it', () => {
    const first = withDepot({ overview: depot(), account: 'connect' }, <YuStage greet={false} />)
    expect(bubbles()).toEqual(["I'm not connected to YouTube yet. Can you connect me?"])
    expect(within(stage()).getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/settings#youtube-account')
    first.unmount()
    withDepot({ overview: depot(), account: 'reconnect' }, <YuStage greet={false} />)
    expect(within(stage()).getByRole('link', { name: 'Reconnect' })).toBeInTheDocument()
  })

  it('leads with the hauling sentence while a production haul is on the road', () => {
    const run = { id: 9, started_at: '', run_type: 'scheduled', status: 'running', videos_discovered: 0, videos_accepted: 0,
      videos_rejected: 0, videos_excluded: 0, videos_deferred: 0, videos_failed: 0, videos_not_yet_evaluated: 0, quota_cost: 0 } as Overview['last_run']
    withDepot({ overview: depot({ last_run: run }), account: null }, <YuStage greet={false} bubbles={[{ text: 'Page fact.' }]} />)
    expect(within(stage()).getByText('Yu · hauling')).toBeInTheDocument()
    expect(bubbles()[0]).toBe('Haul 9 is on the road.')
  })

  it('a calm depot adds nothing: the page bubble stays first', () => {
    withDepot({ overview: depot(), account: null }, <YuStage greet={false} bubbles={[{ text: 'Page fact.' }]} />)
    expect(bubbles()).toEqual(['Page fact.'])
  })
})

// Phones show one bubble (§7, decision by General): the page's own bubble
// wins; the mood label becomes a link to where the mood is resolved. Desktop
// keeps the plain label and the lead bubble. jsdom applies no CSS, so the
// phone/desktop split is asserted through the classes the stylesheet keys on.
describe('YuStage on phones: page bubble first, mood label links to the fix', () => {
  const depot = (over: Partial<Overview> = {}): Overview => ({
    last_run: null, runs_today: 0, error_count: 0, deferred_count: 0,
    quota: { daily_limit: 100, consumed_today: 10, remaining: 90 }, ...over,
  })
  const withDepot = (state: DepotState, ui: React.ReactElement) =>
    render(<MemoryRouter><DepotContext.Provider value={state}>{ui}</DepotContext.Provider></MemoryRouter>)

  it('marks the mood lead bubble so phones show the page bubble instead', () => {
    withDepot({ overview: depot({ error_count: 2 }), account: null }, <YuStage greet={false} bubbles={[{ text: 'You have 3 routes.' }]} />)
    const lead = within(stage()).getByText('2 things went wrong and are waiting in Errors.').closest('.ui-bubble')!
    const page = within(stage()).getByText('You have 3 routes.').closest('.ui-bubble')!
    expect(lead).toHaveClass('yu-stage__lead')
    expect(page).not.toHaveClass('yu-stage__lead')
    expect(stage().querySelector('.yu-stage__bubbles')).toHaveClass('yu-stage__bubbles--paged')
  })

  it.each([
    ['errors', { overview: depot({ error_count: 2 }), account: null }, 'Open errors', '/errors'],
    ['account', { overview: depot(), account: 'reconnect' as const }, 'Reconnect', '/settings#youtube-account'],
    ['stuck haul', { overview: depot({ last_run: { id: 7, status: 'running', endable: true, run_type: 'manual' } as Overview['last_run'] }), account: null }, 'Open haul 7', '/runs/7'],
  ])('needs you / stuck (%s): the phone label is a link to where it is resolved', (_, state, action, href) => {
    withDepot(state as DepotState, <YuStage greet={false} bubbles={[{ text: 'Page fact.' }]} />)
    const link = within(stage()).getByRole('link', { name: new RegExp(`^Yu · .+ \\(${action}\\)$`) })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveClass('yu-stage__label--phone')
    expect(stage().querySelector('p.yu-stage__label--desktop')).toHaveTextContent(/^Yu · /)
  })

  it('offline: the phone label is the page retry action', () => {
    const retry = vi.fn()
    renderStage(<YuStage offline onRetry={retry} greet={false} />)
    fireEvent.click(within(stage()).getByRole('button', { name: "Yu · can't reach the depot (Try again)" }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('a calm mood keeps a plain label everywhere', () => {
    withDepot({ overview: depot(), account: null }, <YuStage greet={false} bubbles={[{ text: 'Page fact.' }]} />)
    expect(stage().querySelector('.yu-stage__label--phone')).toBeNull()
  })

  it('the stylesheet hides the lead on phones only when a page bubble exists, and swaps the labels', () => {
    const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
    const phone = css.slice(css.indexOf('@media (max-width: 1023px)'))
    expect(phone).toMatch(/\.yu-stage__bubbles--paged \.yu-stage__lead\s*\{\s*display:\s*none/)
    expect(phone).toMatch(/\.yu-stage__label--desktop\s*\{\s*display:\s*none/)
    expect(css).toMatch(/@media \(min-width: 1024px\)\s*\{[^}]*\.yu-stage__label--phone\s*\{\s*display:\s*none/)
  })
})

// Ill (§6.2, §6.3, §8, §11.12; SC-104): only a page about a failed haul says so.
describe('YuStage Ill', () => {
  const depot = (over: Partial<Overview> = {}): Overview => ({
    last_run: null, runs_today: 0, error_count: 0, deferred_count: 0,
    quota: { daily_limit: 100, consumed_today: 10, remaining: 90 }, ...over,
  })
  const failedRun = { id: 109, status: 'failed', run_type: 'scheduled' } as Overview['last_run']
  const withDepot = (state: DepotState, ui: React.ReactElement) =>
    render(<MemoryRouter><DepotContext.Provider value={state}>{ui}</DepotContext.Provider></MemoryRouter>)
  const bubbles = () => [...stage().querySelectorAll('.ui-bubble__text')].map((b) => b.textContent)
  const illPage = [{ text: 'Haul 109 failed while discovering new videos.' }, { text: "I couldn't tell what went wrong." }]

  it('a failed haul page: "Yu · ill", its bubbles, and no Chatty greeting', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 11, 0, 45)) // night: Chatty would say "Still up?"
    withDepot({ overview: depot(), account: null }, <YuStage ownHaulPage haulFailed bubbles={illPage} />)
    expect(within(stage()).getByText('Yu · ill')).toBeInTheDocument()
    expect(bubbles()).toEqual(illPage.map((b) => b.text))
    expect(stage().querySelector('svg.yu')).toHaveAttribute('data-mood', 'ill')
  })

  it('wins over out of fuel, and over a haul on the road elsewhere on its own pages', () => {
    const running = { id: 110, status: 'running', run_type: 'scheduled' } as Overview['last_run']
    withDepot({ overview: depot({ quota: { daily_limit: 100, consumed_today: 100, remaining: 0 }, last_run: running }), account: null },
      <YuStage ownHaulPage haulFailed greet={false} bubbles={illPage} />)
    expect(within(stage()).getByText('Yu · ill')).toBeInTheDocument()
    expect(bubbles()).toEqual(illPage.map((b) => b.text))
  })

  it('needs you still wins and leads; the haul bubbles still describe the failure', () => {
    withDepot({ overview: depot({ error_count: 1 }), account: null }, <YuStage ownHaulPage haulFailed greet={false} bubbles={illPage} />)
    expect(within(stage()).getByText('Yu · needs you', { selector: 'p' })).toBeInTheDocument()
    expect(bubbles()).toEqual(['1 thing went wrong and is waiting in Errors.', illPage[0].text])
    expect(within(stage()).getAllByRole('link', { name: 'Open errors' })).toHaveLength(1)
  })

  it('the Journey lead leads on desktop and is the part phones drop', () => {
    withDepot({ overview: depot(), account: null },
      <YuStage ownHaulPage haulFailed greet={false} illLead={[{ text: 'This video is from haul 109, which failed.', actions: [{ label: 'Open haul 109', to: '/runs/109' }] }]} bubbles={[{ text: 'Clip was delivered.' }]} />)
    expect(bubbles()).toEqual(['This video is from haul 109, which failed.', 'Clip was delivered.'])
    expect(within(stage()).getByText('This video is from haul 109, which failed.').closest('.ui-bubble')).toHaveClass('yu-stage__lead')
    expect(stage().querySelector('.yu-stage__bubbles')).toHaveClass('yu-stage__bubbles--paged')
    expect(stage().querySelector('.yu-stage__label--phone')).toBeNull()
  })

  it('other pages are unaffected: a failed latest haul in the depot does not make Yu ill', () => {
    withDepot({ overview: depot({ last_run: failedRun }), account: null }, <YuStage prop="clipboard" greet={false} bubbles={[{ text: 'You have 3 routes.' }]} />)
    expect(within(stage()).getByText('Yu · ready')).toBeInTheDocument()
  })

  it('Read why is an in-page link that moves focus to the failure heading', () => {
    withDepot({ overview: depot(), account: null }, <>
      <YuStage ownHaulPage haulFailed greet={false} bubbles={[{ text: 'x', actions: [{ label: 'Read why', href: '#haul-failed' }] }]} />
      <h2 id="haul-failed" tabIndex={-1}>Haul failed</h2>
    </>)
    const link = within(stage()).getByRole('link', { name: 'Read why' })
    expect(link).toHaveAttribute('href', '#haul-failed')
    fireEvent.click(link)
    expect(document.activeElement).toHaveTextContent('Haul failed')
  })

  it('the Ill drawing: droopy face and a thermometer beside Yu, with every outfit, day and night', () => {
    for (const look of ['tv-cart', 'classic'] as const)
    for (const outfit of [null, ...outfits]) {
      for (const night of [false, true]) {
        const { container, unmount } = render(<Yu look={look} mood="ill" outfit={outfit} sky={{ sky: night ? 'night' : 'day', lightNight: false }} roofLights={outfit === 'christmas' && night} />)
        expect(container.querySelector('[data-face="ill"]')).not.toBeNull()
        expect(container.querySelector('[data-extra-mood="thermometer"]')).not.toBeNull()
        // Ill, not asleep: the screen keeps glowing (Classic: the headlights stay on) at night.
        expect(container.querySelector(look === 'tv-cart' ? '[data-screen-glow]' : '[data-headlights]') !== null).toBe(night)
        unmount()
      }
    }
  })

  it('sways slowly when animated; still under reduced motion and the Still setting', () => {
    const animated = render(<Yu mood="ill" motion="cozy" />)
    expect(animated.container.querySelector('.yu--animated .yu-sway')).not.toBeNull()
    animated.unmount()
    const still = render(<Yu mood="ill" motion="still" />)
    expect(still.container.querySelector('.yu--animated')).toBeNull()
    still.unmount()
    mockReducedMotion(true)
    withDepot({ overview: depot(), account: null }, <YuStage ownHaulPage haulFailed greet={false} />)
    expect(stage().querySelector('.yu--animated')).toBeNull()
    const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
    expect(css).toMatch(/\.yu--animated \.yu-sway \{ animation: yu-sway 4s/)
  })
})

// Lively vs Cozy (design §8, 2026-12-11): Lively differs on every page, every
// day, in every mood; Still keeps the set pieces but moves nothing.
describe('Lively, Cozy and Still on the stage (design §7, §8)', () => {
  const svg = () => stage().querySelector('svg.yu')!
  const flourish = () => svg().getAttribute('data-flourish')
  const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
  // Elements that move: the target of every yu.css rule whose keyframes
  // change position (transform), read from the stylesheet itself. Opacity-only
  // twinkles and glows don't move.
  const movingKeyframes = new Set([...css.matchAll(/@keyframes ([\w-]+) \{([^@]*?)\}\s*\n/g)].filter((m) => m[2].includes('transform')).map((m) => m[1]))
  const movingTargets = [...css.matchAll(/([^{}]+)\{[^{}]*?animation:\s*([\w-]+)/g)]
    .filter((m) => movingKeyframes.has(m[2]))
    .map((m) => m[1].trim().split(/\s+/).pop()!.replace(/\[data-flourish=[^\]]+\]/, ''))
  // Only under the animated gates: under Still the same elements stand still.
  const moving = () => [...stage().querySelectorAll([...new Set(movingTargets)].join(','))].filter((e) => e.closest('.yu--animated, .yu-scene--animated'))

  function at(date: Date) {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(date)
  }
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  // Every flourish name seen while time passes.
  function watch(ms: number, step = 100): Set<string> {
    const seen = new Set<string>()
    for (let t = 0; t < ms; t += step) {
      advance(step)
      const f = flourish()
      if (f) seen.add(f)
    }
    return seen
  }

  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('Lively plays an idle flourish 8–14 s apart in Ready, then returns to rest', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    renderStage(<YuStage mood="ready" greet={false} />)
    expect(svg()).toHaveClass('yu--lively')
    advance(7_900)
    expect(flourish()).toBeNull()
    advance(200)
    expect(['hop', 'look']).toContain(flourish())
    advance(1_000)
    expect(flourish()).toBeNull()
    // The next one comes again within the window.
    expect(watch(14_000).size).toBeGreaterThan(0)
  })

  it('Proud double-hops and Hauling bumps every 3–5 s', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    const { unmount } = renderStage(<YuStage mood="proud" greet={false} />)
    expect([...watch(15_000)]).toEqual(['double-hop'])
    unmount()
    renderStage(<YuStage mood="hauling" greet={false} />)
    advance(2_900)
    expect(flourish()).toBeNull()
    advance(200)
    expect(flourish()).toBe('bump')
  })

  it('no flourish in a worried, ill or asleep mood, nor in Cozy', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    for (const mood of ['out-of-fuel', 'ill', 'needs-you', 'stuck', 'offline'] as const) {
      const { unmount } = renderStage(<YuStage mood={mood} greet={false} />)
      expect(watch(30_000, 500).size, mood).toBe(0)
      // Lively is still visible: the outfit and scene move more.
      expect(svg()).toHaveClass('yu--lively')
      unmount()
      // Settings' wrench turn belongs to Ready only.
      const ws = renderStage(<YuStage mood={mood} prop="workshop" greet={false} />)
      expect(watch(30_000, 500).size, `${mood} in the workshop`).toBe(0)
      ws.unmount()
    }
    setYuPrefs({ motion: 'cozy' })
    renderStage(<YuStage mood="ready" greet={false} />)
    expect(watch(60_000, 500).size).toBe(0)
    expect(svg()).not.toHaveClass('yu--lively')
  })

  it('Pause cancels a pending flourish and ends one in progress at once', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    renderStage(<YuStage mood="ready" greet={false} />)
    advance(8_100)
    expect(flourish()).not.toBeNull()
    act(() => fireEvent.click(within(stage()).getByRole('button', { name: 'Pause animation' })))
    expect(flourish()).toBeNull()
    expect(watch(60_000, 500).size).toBe(0)
    expect(stage().querySelector('.yu-ambient, .yu-particle')).toBeNull()
    expect(moving()).toHaveLength(0)
  })

  it('no flourish while keyboard focus is inside the stage', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    renderStage(<YuStage mood="ready" greet={false} bubbles={[{ text: 'x', actions: [{ label: 'Open errors', to: '/errors' }] }]} />)
    const link = within(stage()).getByRole('link', { name: 'Open errors' })
    act(() => link.focus())
    expect(watch(30_000, 500).size).toBe(0)
    act(() => link.blur())
    expect(watch(14_100).size).toBeGreaterThan(0)
  })

  it('Lively has two to three times the particles, and an ambient layer on days without any', () => {
    at(new Date(2026, 11, 9, 12, 0))
    setYuPrefs({ motion: 'cozy' })
    const cozy = renderStage(<YuStage mood="ready" greet={false} />)
    const cozyCount = stage().querySelectorAll('.yu-particle').length
    expect(cozyCount).toBeGreaterThan(0)
    cozy.unmount()
    setYuPrefs({ motion: 'lively' })
    const lively = renderStage(<YuStage mood="ready" greet={false} />)
    const livelyCount = stage().querySelectorAll('.yu-particle').length
    expect(livelyCount).toBeGreaterThanOrEqual(2 * cozyCount)
    expect(livelyCount).toBeLessThanOrEqual(16)
    lively.unmount()

    const ambient = (outfit: string | null, date: Date, kind: string) => {
      vi.setSystemTime(date)
      setYuPrefs({ motion: 'lively', seasonalOutfits: outfit !== null })
      const r = renderStage(<YuStage mood="out-of-fuel" greet={false} />)
      expect(stage().querySelector(`[data-ambient="${kind}"]`), `${outfit} ${kind}`).not.toBeNull()
      r.unmount()
      setYuPrefs({ motion: 'cozy' })
      const c = renderStage(<YuStage mood="out-of-fuel" greet={false} />)
      expect(stage().querySelector('[data-ambient]'), `cozy ${kind}`).toBeNull()
      c.unmount()
    }
    ambient('spring', new Date(2026, 3, 20, 12, 0), 'petals')
    ambient('may17', new Date(2026, 4, 17, 12, 0), 'flag-confetti')
    ambient('summer', new Date(2026, 6, 10, 12, 0), 'seeds')
    ambient('summer', new Date(2026, 6, 10, 23, 50), 'fireflies')
    ambient(null, new Date(2026, 6, 10, 12, 0), 'clouds')
    ambient(null, new Date(2026, 0, 10, 23, 0), 'shooting-star')
  })

  it('at most about 24 moving elements, on every day and sky, Lively included', () => {
    const dates = [
      new Date(2026, 0, 1), new Date(2026, 1, 10), new Date(2026, 3, 1), new Date(2026, 3, 20), new Date(2026, 4, 17),
      new Date(2026, 6, 10), new Date(2026, 5, 23), new Date(2026, 9, 10), new Date(2026, 9, 28), new Date(2026, 11, 9), new Date(2026, 11, 21),
    ]
    setYuPrefs({ motion: 'lively' })
    for (const d of dates) {
      for (const hour of [9, 12, 16, 23]) {
        for (const seasonal of [true, false]) {
          at(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0))
          setYuPrefs({ seasonalOutfits: seasonal })
          const r = renderStage(<YuStage mood="proud" greet={false} />)
          expect(movingTargets.length).toBeGreaterThan(15)
          expect(moving().length, `${d.toDateString()} ${hour}h ${seasonal}`).toBeLessThanOrEqual(24)
          r.unmount()
        }
      }
    }
  })

  it('Still: set pieces stand at rest and nothing moves; reduced motion does the same to Lively', () => {
    at(new Date(2026, 11, 21, 23, 0))
    setYuPrefs({ motion: 'still' })
    const still = renderStage(<YuStage mood="ready" prop="mirror" />)
    expect(stage().querySelector('[data-extra="tree"]')).not.toBeNull()
    expect(stage().querySelector('[data-extra="lantern"]')).not.toBeNull()
    expect(stage().querySelector('.yu-scene-slot [data-extra="tree"]')).not.toBeNull()
    expect(stage().querySelectorAll('.yu--animated, .yu-scene--animated')).toHaveLength(0)
    expect(stage().querySelector('.yu-particle, [data-ambient], [data-flourish]')).toBeNull()
    still.unmount()
    mockReducedMotion(true)
    setYuPrefs({ motion: 'lively' })
    renderStage(<YuStage mood="ready" prop="mirror" />)
    expect(stage()).toHaveAttribute('data-motion', 'still')
    expect(stage().querySelector('[data-extra="tree"]')).not.toBeNull()
    expect(stage().querySelectorAll('.yu--animated, .yu-scene--animated, .yu--lively')).toHaveLength(0)
    expect(stage().querySelector('.yu-particle, [data-ambient]')).toBeNull()
    expect(watch(60_000, 1_000).size).toBe(0)
  })

  it('the Halloween pumpkin stands in the scenery slot, not in Yu\'s hand', () => {
    at(new Date(2026, 9, 28, 12, 0))
    setYuPrefs({ motion: 'still' })
    renderStage(<YuStage mood="ready" prop="magnifier" />)
    expect(svg().querySelector('ellipse[fill="#f28c1a"]')).toBeNull()
    expect(stage().querySelector('.yu-scene-slot [data-extra="pumpkin"]')).not.toBeNull()
  })

  it('a set piece gives the bubbles their right margin on phones so they never cover it (desktop keeps 152 px always)', () => {
    at(new Date(2026, 11, 9, 12, 0))
    renderStage(<YuStage mood="ready" />)
    expect(stage()).toHaveClass('yu-stage--slot')
    expect(css).toMatch(/\.yu-stage--slot \.yu-stage__bubbles \{[^}]*padding-right: var\(--yu-talk-margin\)/)
    expect(css).toMatch(/\.yu-scene-slot \{[^}]*z-index/)
  })

  // Lift (px, upward) of the stylesheet's translateY in one keyframes block.
  const keyframes = (name: string) => css.match(new RegExp(`@keyframes ${name} \\{(.*)\\}\\s*\\n`))?.[1] ?? ''
  const maxLift = (name: string) => Math.max(0, ...[...keyframes(name).matchAll(/translateY\((-?[\d.]+)px\)/g)].map((m) => -Number(m[1])))
  const yuSource = readFileSync(join(process.cwd(), 'src/yu/Yu.tsx'), 'utf8')
  const bodyClass = (mood: string) => yuSource.match(new RegExp(`'?${mood}'?: '(yu-[\\w-]+)'`))![1]
  const animationOf = (selectorEnd: string) => css.match(new RegExp(`\\.yu--animated ${selectorEnd.replace('.', '\\.')} \\{ animation: ([\\w-]+)`))?.[1]

  it('a flourish never lifts Yu more than 6 px, counting the mood\'s own body motion', () => {
    for (const [mood, flourishes] of [['ready', ['hop', 'look']], ['proud', ['double-hop']], ['hauling', ['bump']]] as const) {
      const body = bodyClass(mood)
      const bodyAnim = animationOf(`.${body}`)!
      expect(bodyAnim, mood).toBeTruthy()
      for (const f of flourishes) {
        const flourishAnim = css.match(new RegExp(`\\[data-flourish='${f}'\\] [^{]*\\{ animation: (yu-flourish-[\\w-]+)`))![1]
        const suppressed = new RegExp(`\\[data-flourish='${f}'\\][^{]*\\.${body}[^{]*\\{ animation: none`).test(css)
        const lift = maxLift(flourishAnim) + (suppressed ? 0 : maxLift(bodyAnim))
        expect(lift, `${mood} ${f}`).toBeLessThanOrEqual(6)
        // Every lifting flourish replaces the body's own lift while it plays.
        if (maxLift(flourishAnim) > 0) expect(suppressed, `${mood} ${f} suppresses ${body}`).toBe(true)
      }
    }
  })

  it.each([
    ['tv-cart', 4],
    ['classic', 2],
  ] as const)("Ready's hop turns the casters or wheels once (%s)", (look, wheels) => {
    setYuPrefs({ motion: 'lively', look })
    at(new Date(2026, 3, 14, 12, 0))
    renderStage(<YuStage mood="ready" greet={false} />)
    expect(svg().querySelectorAll('.yu-wheel')).toHaveLength(wheels)
    const rule = css.match(/\[data-flourish='hop'\] \.yu-wheel \{ animation: ([\w-]+) ([\d.]+)s \w+ 1;/)
    expect(rule).not.toBeNull()
    expect(keyframes(rule![1])).toMatch(/rotate\(360deg\)/)
    expect(Number(rule![2])).toBeLessThanOrEqual(0.5)
  })

  it('Lively New Year confetti falls a finite number of times', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 11, 30, 12, 0))
    renderStage(<YuStage mood="ready" greet={false} />)
    const confetti = [...stage().querySelectorAll('.yu-particle--confetti')]
    expect(confetti.length).toBeGreaterThan(0)
    // No endless particle rule may win over the finite confetti rule: one
    // that matches and is more specific, or as specific and later.
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m, i) => ({ sel: m[1].trim(), body: m[2], i }))
    const own = rules.find((r) => r.sel === '.yu-scene--animated .yu-particle--confetti')!
    const classes = (sel: string) => (sel.match(/\./g) ?? []).length
    for (const el of confetti) {
      const winning = rules
        .filter((r) => /animation:[^;]*infinite/.test(r.body) && r.sel.startsWith('.yu-scene--animated ') && el.matches(r.sel.replace('.yu-scene--animated ', '')))
        .filter((r) => classes(r.sel) > classes(own.sel) || (classes(r.sel) === classes(own.sel) && r.i > own.i))
        .map((r) => r.sel)
      expect(winning, el.className).toEqual([])
    }
    expect(css).toMatch(/\.yu-scene--animated \.yu-particle--confetti \{ animation: yu-fall 5s linear 2; \}/)
  })

  it('Settings describes each Motion option before choosing (§9.5)', () => {
    render(<MemoryRouter><YuLooksSettings preview={todaysLook} onPreviewChange={() => {}} /></MemoryRouter>)
    const group = screen.getByRole('group', { name: 'Motion' })
    expect(within(group).getByRole('radio', { name: 'Still' })).toHaveAccessibleDescription('Yu and the scene stay still.')
    expect(within(group).getByRole('radio', { name: 'Cozy' })).toHaveAccessibleDescription('Yu breathes and blinks; a little snow, leaves or sparkle in season.')
    expect(within(group).getByRole('radio', { name: 'Lively' })).toHaveAccessibleDescription('Yu hops and looks around now and then, more falls from the sky, and the Board celebrates new deliveries.')
  })
})

describe('Lucia day, the witch hat and night-readable extras (design §6.3, §6.4)', () => {
  const at = (d: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(d)
  }
  const yuSvg = () => stage().querySelector('svg.yu')!
  const LUCIA_NIGHT = new Date(2026, 11, 13, 22, 0)
  const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')

  it('13 Dec: the candle crown and gown replace the Christmas outfit, the tree gets a candle, no roof lights, and Yu says "Happy Lucia day!"', () => {
    at(LUCIA_NIGHT)
    setYuPrefs({ motion: 'cozy' })
    renderStage(<YuStage mood="ready" bubbles={[{ text: 'All quiet.' }]} />)
    expect(yuSvg()).toHaveAttribute('data-outfit', 'lucia')
    expect(yuSvg().querySelectorAll('[data-outfit="lucia"] .yu-flame-candle')).toHaveLength(5)
    expect(yuSvg().querySelector('[data-outfit="christmas"]')).toBeNull()
    expect(yuSvg().querySelector('[data-roof-lights]')).toBeNull()
    expect([...stage().querySelectorAll('.yu-scene-slot [data-extra]')].map((e) => e.getAttribute('data-extra'))).toEqual(['tree', 'candle'])
    expect(stage().querySelector('.yu-ground')).toHaveClass('yu-ground--snow')
    expect(within(stage()).getByText('Happy Lucia day! All quiet.')).toBeInTheDocument()
  })

  it('12 Dec at night keeps the Christmas outfit and its roof lights', () => {
    at(new Date(2026, 11, 12, 22, 0))
    renderStage(<YuStage mood="ready" />)
    expect(yuSvg()).toHaveAttribute('data-outfit', 'christmas')
    expect(yuSvg().querySelector('[data-roof-lights]')).not.toBeNull()
  })

  it('the flames flicker in Cozy and Lively and stand steady under Still, reduced motion and Pause', () => {
    // The flicker is the existing 1.4 s flame cycle, only under the animated classes.
    expect(css).toMatch(/\.yu--animated \.yu-flame-candle \{[^}]*animation: yu-flicker 1\.4s/)
    expect(css).toMatch(/\.yu-scene--animated \.yu-flame \{[^}]*animation: yu-flicker 1\.4s/)
    // The halo never pulses: it carries no flame class.
    expect(css).not.toMatch(/yu-halo[^{]*\{[^}]*animation/)
    at(LUCIA_NIGHT)
    for (const motion of ['cozy', 'lively'] as const) {
      setYuPrefs({ motion })
      const r = renderStage(<YuStage mood="ready" />)
      expect(yuSvg()).toHaveClass('yu--animated')
      expect(stage().querySelector('.yu-scene')).toHaveClass('yu-scene--animated')
      expect(stage().querySelector('[data-extra="candle"] .yu-flame')).not.toBeNull()
      r.unmount()
    }
    const steady = () => {
      expect(yuSvg().querySelectorAll('.yu-flame-candle')).toHaveLength(5)
      expect(stage().querySelector('[data-extra="candle"]')).not.toBeNull()
      expect(stage().querySelectorAll('.yu--animated, .yu-scene--animated')).toHaveLength(0)
    }
    setYuPrefs({ motion: 'still' })
    const still = renderStage(<YuStage mood="ready" />)
    steady()
    still.unmount()
    setYuPrefs({ motion: 'lively' })
    mockReducedMotion(true)
    const reduced = renderStage(<YuStage mood="ready" />)
    steady()
    reduced.unmount()
    mockReducedMotion(false)
    renderStage(<YuStage mood="ready" />)
    act(() => fireEvent.click(within(stage()).getByRole('button', { name: 'Pause animation' })))
    steady()
  })

  it('the bow tails and the witch hat tip are the soft parts that swing only in Lively', () => {
    expect(css).toMatch(/\.yu--animated\.yu--lively \.yu-lucia-tails \{[^}]*animation:/)
    expect(css).toMatch(/\.yu--animated\.yu--lively \.yu-witch-tip \{[^}]*animation:/)
    const lucia = render(<Yu mood="ready" outfit="lucia" motion="lively" />)
    expect(lucia.container.querySelector('.yu-lucia-tails')).not.toBeNull()
    lucia.unmount()
    const witch = render(<Yu mood="ready" outfit="halloween" motion="lively" />)
    expect(witch.container.querySelector('.yu-witch-tip')).not.toBeNull()
  })

  // Revised 2026-12-11 after the PR #29 review: one outlined treatment on
  // every sky (contrast.test.ts checks the colours at the glyphs' real rows).
  const everySky = [
    { sky: 'morning', lightNight: false },
    { sky: 'day', lightNight: false },
    { sky: 'dusk', lightNight: false },
    { sky: 'night', lightNight: false },
    { sky: 'night', lightNight: true },
  ] as const

  it('the witch hat has a light rim over a dark edge on every sky, the edge drawn first', () => {
    for (const sky of everySky) {
      const r = render(<Yu mood="ready" outfit="halloween" sky={sky} />)
      const hat = r.container.querySelector('[data-outfit="halloween"]')!
      const rims = [...hat.querySelectorAll('[data-rim]')]
      const edges = [...hat.querySelectorAll('[data-rim-edge]')]
      expect(rims).toHaveLength(3)
      expect(edges).toHaveLength(3)
      expect(new Set(rims.map((e) => e.getAttribute('stroke')))).toEqual(new Set(['#d9c8ff']))
      expect(new Set(edges.map((e) => e.getAttribute('stroke')))).toEqual(new Set(['#2b1a05']))
      // Brim and cone: 1.8 units over a 5.8-unit edge.
      expect(rims.filter((e) => e.getAttribute('stroke-width') === '1.8')).toHaveLength(2)
      expect(edges.filter((e) => e.getAttribute('stroke-width') === '5.8')).toHaveLength(2)
      // Every edge comes before every rim in drawing order.
      const all = [...hat.querySelectorAll('[data-rim], [data-rim-edge]')]
      expect(all.slice(0, 3).every((e) => e.hasAttribute('data-rim-edge')), JSON.stringify(sky)).toBe(true)
      r.unmount()
    }
    // The pumpkin stays in the scenery slot; nothing is held.
    at(new Date(2026, 9, 31, 22, 0))
    renderStage(<YuStage mood="ready" prop="magnifier" />)
    expect(yuSvg().querySelector('[data-outfit="halloween"] [data-rim]')).not.toBeNull()
    expect(stage().querySelector('.yu-scene-slot [data-extra="pumpkin"]')).not.toBeNull()
  })

  it('"z z" and "?" are a light fill over an ink outline painted under it, on every sky', () => {
    for (const mood of ['out-of-fuel', 'stuck'] as const) {
      for (const sky of everySky) {
        const r = render(<Yu mood={mood} sky={sky} />)
        const g = r.container.querySelector('[data-extra-mood]')!
        expect(g).toHaveAttribute('fill', '#fff3e0')
        expect(g).toHaveAttribute('stroke', '#2b1a05')
        expect(g).toHaveAttribute('stroke-width', '4')
        expect(g).toHaveAttribute('paint-order', 'stroke')
        expect(g).toHaveAttribute('stroke-linejoin', 'round')
        r.unmount()
      }
    }
  })

  it('a Settings sky preview needs nothing special: the same treatment on any previewed sky', () => {
    at(new Date(2026, 9, 28, 12, 0)) // a Halloween day
    const r = renderStage(<YuStage mood="out-of-fuel" previewSky={{ sky: 'night', lightNight: false }} />)
    expect(stage().querySelector('[data-extra-mood="zz"]')).toHaveAttribute('fill', '#fff3e0')
    expect(stage().querySelector('[data-outfit="halloween"] [data-rim]')).toHaveAttribute('stroke', '#d9c8ff')
    expect(stage().querySelector('[data-extra="bats"] path')).toHaveAttribute('stroke', '#cbbfe6')
    r.unmount()
    at(new Date(2026, 9, 28, 23, 0)) // a Halloween night, previewing day
    renderStage(<YuStage mood="out-of-fuel" previewSky={{ sky: 'day', lightNight: false }} />)
    expect(stage().querySelector('[data-extra-mood="zz"]')).toHaveAttribute('stroke', '#2b1a05')
    expect(stage().querySelector('[data-outfit="halloween"] [data-rim]')).toHaveAttribute('stroke', '#d9c8ff')
    expect(stage().querySelector('[data-extra="bats"]')).toBeNull()
  })
})

describe("Yu's workshop on Settings (design §7 workshop props, §8)", () => {
  const svg = () => stage().querySelector('svg.yu')!
  const flourish = () => svg().getAttribute('data-flourish')
  const css = readFileSync(join(process.cwd(), 'src/yu/yu.css'), 'utf8')
  function at(date: Date) {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(date)
  }
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  function watch(ms: number, step = 100): Set<string> {
    const seen = new Set<string>()
    for (let t = 0; t < ms; t += step) {
      advance(step)
      const f = flourish()
      if (f) seen.add(f)
    }
    return seen
  }
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('draws a wrench and an open toolbox in front of the mood extras, with every mood', () => {
    for (const look of ['tv-cart', 'classic'] as const)
    for (const mood of moods) {
      const { container, unmount } = render(<Yu look={look} mood={mood} prop="workshop" outfit="christmas" />)
      const ws = container.querySelector('g[data-prop="workshop"]')!
      expect(ws, mood).not.toBeNull()
      expect(ws.querySelector('.yu-wrench')).not.toBeNull()
      // Classic: on the ground beside Yu; TV cart: on the shelf.
      const box = container.querySelector(look === 'classic' ? 'g[data-prop="workshop"] [data-toolbox]' : '[data-shelf] [data-toolbox]')
      expect(box, `${look} ${mood}`).not.toBeNull()
      // Drawn after the mood extras: Hauling's speed lines pass behind the toolbox.
      const extras = container.querySelector('[data-extra-mood], .yu-speed, .yu-twinkle')
      if (extras) expect(extras.compareDocumentPosition(ws) & Node.DOCUMENT_POSITION_FOLLOWING, mood).toBeTruthy()
      unmount()
    }
  })

  it("the model's wrench boxes match the drawn wrench (head, handle and ring with their ink outline)", () => {
    const { container } = render(<Yu mood="ready" prop="workshop" />)
    const outline = container.querySelector('.yu-wrench path')!
    const ring = container.querySelector('.yu-wrench circle')!
    const n = outline.getAttribute('d')!.match(/-?[\d.]+/g)!.map(Number)
    // M x0 y0 L x1 y1 M ax ay a r r 0 1 0 dx dy
    const [x0, y0, x1, y1, ax, ay, r, , , , , dx, dy] = n
    const half = Number(outline.getAttribute('stroke-width')) / 2
    // The open-jaw arc: large arc, counter-clockwise, from (ax, ay) to (bx, by).
    const [bx, by] = [ax + dx, ay + dy]
    const [mx, my, d] = [(ax + bx) / 2, (ay + by) / 2, Math.hypot(dx, dy)]
    const h = Math.sqrt(r * r - (d * d) / 4)
    const centres = [[mx - (h * dy) / d, my + (h * dx) / d], [mx + (h * dy) / d, my - (h * dx) / d]]
    const pts: number[][] = []
    for (const [cx, cy] of centres) {
      const a1 = Math.atan2(ay - cy, ax - cx)
      let span = a1 - Math.atan2(by - cy, bx - cx)
      while (span < 0) span += 2 * Math.PI
      if (span <= Math.PI) continue
      for (let i = 0; i <= 200; i++) pts.push([cx + r * Math.cos(a1 - (span * i) / 200), cy + r * Math.sin(a1 - (span * i) / 200)])
    }
    const extent = (ps: number[][], pad: number) => ({
      x: Math.min(...ps.map((p) => p[0])) - pad,
      y: Math.min(...ps.map((p) => p[1])) - pad,
      r: Math.max(...ps.map((p) => p[0])) + pad,
      b: Math.max(...ps.map((p) => p[1])) + pad,
    })
    const [cx, cy, rr] = ['cx', 'cy', 'r'].map((a) => Number(ring.getAttribute(a)))
    const ringPad = rr + Number(ring.getAttribute('stroke-width')) / 2
    const headE = extent(pts, half)
    const handleE = extent([[x0, y0], [x1, y1]], half)
    const handleWithRing = { x: Math.min(handleE.x, cx - ringPad), y: handleE.y, r: handleE.r, b: Math.max(handleE.b, cy + ringPad) }
    const [head, handle] = propBoxes('workshop')
    const near = (box: { x: number; y: number; w: number; h: number }, e: typeof headE, what: string) => {
      for (const [k, got, want] of [['x', box.x, e.x], ['y', box.y, e.y], ['right', box.x + box.w, e.r], ['bottom', box.y + box.h, e.b]] as const)
        expect(Math.abs(got - want), `${what} ${k}: model ${got} drawing ${want.toFixed(2)}`).toBeLessThanOrEqual(0.6)
    }
    near(head, headE, 'head')
    near(handle, handleWithRing, 'handle')
  })

  it('Lively adds a wrench turn to Ready on Settings only', () => {
    setYuPrefs({ motion: 'lively' })
    at(new Date(2026, 3, 14, 12, 0))
    // Math.random 0.99 picks the last flourish of the set: the wrench turn.
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const ws = renderStage(<YuStage mood="ready" prop="workshop" greet={false} />)
    expect(watch(14_100)).toEqual(new Set(['wrench-turn']))
    ws.unmount()
    renderStage(<YuStage mood="ready" prop="mirror" greet={false} />)
    expect(watch(14_100)).not.toContain('wrench-turn')
  })

  it('the wrench turn lasts 0.8 s, rotates to −15° about the ring and back, and plays only when animated', () => {
    expect(css).toMatch(/@keyframes yu-flourish-wrench \{ 0%, 100% \{ transform: rotate\(0\); \} 50% \{ transform: rotate\(-15deg\); \} \}/)
    expect(css).toMatch(/\.yu--animated\[data-flourish='wrench-turn'\] \.yu-wrench \{ animation: yu-flourish-wrench 0\.8s ease-in-out 1; transform-box: view-box; transform-origin: 8\.7px 74px; \}/)
  })

  it('no wrench turn under Cozy, Still, reduced motion or Pause', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    at(new Date(2026, 3, 14, 12, 0))
    for (const motion of ['cozy', 'still'] as const) {
      setYuPrefs({ motion })
      const r = renderStage(<YuStage mood="ready" prop="workshop" greet={false} />)
      expect(watch(30_000, 500).size, motion).toBe(0)
      r.unmount()
    }
    setYuPrefs({ motion: 'lively' })
    mockReducedMotion(true)
    const reduced = renderStage(<YuStage mood="ready" prop="workshop" greet={false} />)
    expect(watch(30_000, 500).size).toBe(0)
    expect(svg()).not.toHaveClass('yu--animated')
    reduced.unmount()
    mockReducedMotion(false)
    renderStage(<YuStage mood="ready" prop="workshop" greet={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }))
    expect(watch(30_000, 500).size).toBe(0)
  })
})
