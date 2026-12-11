import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import * as mock from '../api/mock'
import { ToastProvider } from '../components/ToastProvider'

// Insights (Depot Board §5): Channels (default), Trends and Quota sections.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('Insights sections', () => {
  it('offers Channels, Trends and Quota as links and marks the current one', async () => {
    renderAt('/analytics/channels')
    const tabs = await screen.findByRole('navigation', { name: 'Insights sections' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Channels', '/analytics/channels'],
      ['Trends', '/analytics'],
      ['Quota', '/analytics?tab=quota'],
    ])
    expect(within(tabs).getByRole('link', { name: 'Channels' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Trends' })).not.toHaveAttribute('aria-current')
  })

  it('shows today\'s quota budget and its breakdown on the Quota section', async () => {
    vi.spyOn(mock, 'getQuota').mockResolvedValue({
      budget: { daily_limit: 10000, consumed_today: 3100, remaining: 6900 },
      breakdown: [{ operation_type: 'playlistItems.insert', units_consumed: 3000, call_count: 60 }],
    })
    renderAt('/analytics?tab=quota')
    expect(await screen.findByRole('heading', { level: 1, name: 'Insights · Quota' })).toBeInTheDocument()
    const strip = document.querySelector('dl[aria-label="Today\'s YouTube quota"]') as HTMLElement
    expect(strip).toHaveTextContent('Daily limit10000')
    expect(strip).toHaveTextContent('Used today3100')
    expect(strip).toHaveTextContent('Left6900')
    expect(screen.getByRole('cell', { name: 'playlistItems.insert' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Insights sections' })).getByRole('link', { name: 'Quota' })).toHaveAttribute('aria-current', 'page')
  })

  // BR-048: Trends and Quota show nothing from YouTube, so no source label.
  it('has no source label on Insights · Trends or Insights · Quota', async () => {
    for (const [path, h1] of [['/analytics?tab=quota', 'Insights · Quota'], ['/analytics', 'Insights · Trends']]) {
      const { unmount } = renderAt(path)
      await screen.findByRole('heading', { level: 1, name: h1 })
      await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull())
      expect(screen.queryByRole('button', { name: 'About the sources' })).toBeNull()
      expect(screen.queryByText(/from YouTube/)).toBeNull()
      unmount()
    }
  })

  it('reports a quota read failure with a retry, never zeros', async () => {
    vi.spyOn(mock, 'getQuota').mockRejectedValue(new Error('offline'))
    renderAt('/analytics?tab=quota')
    expect(await screen.findByText('Failed to load quota. Check your connection and try again.')).toBeInTheDocument()
    expect(screen.queryByText('Daily limit')).toBeNull()
  })
})
