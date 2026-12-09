import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from './TopBar'
import { BottomNav, PhoneHeader } from './BottomNav'
import { DepotContext } from '../yu/depot'
import { isCurrent, settingsItem, haulsItem } from './nav'
import App from '../App'

// Depot Board navigation (design §5): five items plus Settings, all paths unchanged.
describe('navigation', () => {
  it('the desktop top bar lists Board, Routes, Hauls, Videos and Insights, then Settings', () => {
    render(
      <MemoryRouter initialEntries={['/runs/4']}>
        <TopBar />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['Board', 'Routes', 'Hauls', 'Videos', 'Insights'])
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/', '/routes', '/runs', '/videos', '/analytics/channels'])
    expect(within(nav).getByRole('link', { name: 'Hauls' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Board' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    // Errors is reachable from the Board and Yu, not from the navigation.
    expect(screen.queryByRole('link', { name: /errors/i })).toBeNull()
  })

  it('marks Settings current on the Settings, Backtest and History pages', () => {
    for (const p of ['/settings', '/backtest', '/history/3']) expect(isCurrent(settingsItem, p)).toBe(true)
    expect(isCurrent(haulsItem, '/runsx')).toBe(false)
    render(
      <MemoryRouter initialEntries={['/backtest']}>
        <TopBar />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  })

  it('the phone bar has Board, Routes, Hauls, Videos and More; More opens Insights and Settings', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <BottomNav />
      </MemoryRouter>,
    )
    const bar = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(bar).getAllByRole('listitem')).toHaveLength(5)
    expect(within(bar).getAllByRole('link').map((a) => a.textContent)).toEqual(['Board', 'Routes', 'Hauls', 'Videos'])
    const more = screen.getByRole('button', { name: 'More' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Insights' })).toBeNull()
    fireEvent.click(more)
    expect(more).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Insights' })).toHaveAttribute('href', '/analytics/channels')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(more).toHaveFocus()
  })

  it('routes /videos and /videos/:videoId', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/videos']}>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Videos' })).toBeInTheDocument()
    unmount()
    render(
      <MemoryRouter initialEntries={['/videos/bad']}>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByText(/is not a valid video ID/)).toBeInTheDocument()
  })

  it('keeps the skip link and the main landmark', () => {
    render(
      <MemoryRouter initialEntries={['/videos']}>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
  })
})

// §6.2: the account's "needs you" reaches every page's Yu stage, not only the Board's.
describe('account state in the depot', () => {
  it('Yu needs you on the Videos page when the account needs reconnecting', async () => {
    const mock = await import('../api/mock')
    const spy = vi.spyOn(mock, 'getAccountStatus').mockResolvedValue({ connected: false, email: undefined, authorization_state: 'reconnect_required' } as Awaited<ReturnType<typeof mock.getAccountStatus>>)
    render(
      <MemoryRouter initialEntries={['/videos']}>
        <App />
      </MemoryRouter>,
    )
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · needs you', { selector: 'p' })).toBeInTheDocument()
    // The Chatty greeting may lead the first bubble.
    expect(within(stage).getByText(/YouTube isn't accepting my access\. Can you reconnect me\?$/)).toBeInTheDocument()
    expect(within(stage).getByRole('link', { name: 'Reconnect' })).toHaveAttribute('href', '/settings#youtube-account')
    expect(within(stage).getByText('Search by title, video ID or YouTube link.')).toBeInTheDocument()
    spy.mockRestore()
  })
})

describe('phone fuel gauge', () => {
  // aria-label on a <p> is not announced (it has no role that takes a name),
  // so the figure must be real text that assistive technology reads.
  it('is announced as "YouTube quota: N % left"', () => {
    const overview = {
      last_run: null, runs_today: 0, error_count: 0, deferred_count: 0,
      quota: { daily_limit: 10000, consumed_today: 6000, remaining: 4000 },
    }
    render(
      <MemoryRouter>
        <DepotContext.Provider value={{ overview, accountNeedsReconnect: false }}>
          <PhoneHeader />
        </DepotContext.Provider>
      </MemoryRouter>,
    )
    const header = screen.getByRole('banner')
    const name = within(header).getByText('YouTube quota: 40 % left')
    expect(name.closest('[aria-hidden="true"]')).toBeNull()
    expect(header.querySelector('[aria-label]:not(a)')).toBeNull()
  })
})
