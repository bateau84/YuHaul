import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { YuStage } from '../components/ui'
import { Yu } from './Yu'
import { YuLooksSettings } from './YuLooksSettings'
import { todaysLook } from './wardrobe'
import { moods } from './mood'
import { outfits } from './calendar'
import { setYuPrefs } from './prefs'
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
  it('dresses for the date and paints the sky from the clock', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 23, 10))
    renderStage(<YuStage mood="ready" />)
    const svg = stage().querySelector('svg.yu')!
    expect(svg).toHaveAttribute('data-outfit', 'christmas')
    expect(stage().querySelector('.yu-scene')).toHaveAttribute('data-sky', 'night')
  })

  it('night never means asleep: headlights on, Ready face kept', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 9, 23, 10))
    renderStage(<YuStage mood="ready" />)
    const svg = stage().querySelector('svg.yu')!
    expect(svg).toHaveAttribute('data-mood', 'ready')
    expect(svg.querySelector('[data-face="ready"]')).not.toBeNull()
    expect(svg.querySelector('[data-face="out-of-fuel"]')).toBeNull()
    expect(svg.querySelector('[data-headlights]')).not.toBeNull()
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
      const { container, unmount } = render(<Yu mood={mood} outfit="christmas" prop="clipboard" night roofLights />)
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
    const rules = [...css.matchAll(/([^{}]+)\{[^{}]*?animation:\s*([\w-]+)\s+([\d.]+)s/g)]
    expect(rules.length).toBeGreaterThan(10)
    for (const [, selector, , seconds] of rules) {
      expect(selector).toMatch(/\.yu--animated|\.yu-scene--animated/)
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
    localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ motion: 'lively' }))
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
    for (const outfit of [null, ...outfits]) {
      for (const night of [false, true]) {
        const { container, unmount } = render(<Yu mood="ill" outfit={outfit} night={night} roofLights={outfit === 'christmas' && night} />)
        expect(container.querySelector('[data-face="ill"]')).not.toBeNull()
        expect(container.querySelector('[data-extra-mood="thermometer"]')).not.toBeNull()
        // Ill, not asleep: the headlights stay on at night.
        expect(container.querySelector('[data-headlights]') !== null).toBe(night)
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
