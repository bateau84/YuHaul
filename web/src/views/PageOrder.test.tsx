import { afterEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { ToastProvider } from '../components/ToastProvider'

// Page heading first (Depot Board design §7, §9.1, SC-103 step 2): on every
// page the h1 comes before the Yu stage in DOM order, so a screen reader meets
// the page's name before Yu, and the stage follows it visually.
const pages: Array<[path: string, h1: string | RegExp]> = [
  ['/', 'Board'],
  ['/routes', 'Routes'],
  ['/routes/new', /route/i],
  ['/runs', 'Hauls'],
  ['/runs/1', 'Haul 1'],
  ['/videos', 'Videos'],
  ['/analytics', 'Insights · Trends'],
  ['/analytics?tab=quota', 'Insights · Quota'],
  ['/analytics/channels', 'Insights · Channels'],
  ['/errors', 'Errors'],
  ['/settings', 'Settings'],
  ['/backtest', /Backtest/],
  ['/history', /History/],
  ['/nope', 'Page not found'],
]

afterEach(() => localStorage.clear())

describe('the page h1 comes before the Yu stage', () => {
  it.each(pages)('%s', async (path, h1) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </MemoryRouter>,
    )
    const heading = await screen.findByRole('heading', { level: 1, name: h1 })
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(heading.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
