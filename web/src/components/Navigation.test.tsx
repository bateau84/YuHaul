import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from './TopBar'
import { BottomNav } from './BottomNav'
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
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/', '/routes', '/runs', '/videos', '/analytics'])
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
    expect(screen.getByRole('link', { name: 'Insights' })).toHaveAttribute('href', '/analytics')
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
