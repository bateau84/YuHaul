import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import { defaultYuPrefs, setYuPrefs } from '../yu/prefs'

// Offline is not a Board-only mood (design §6.2, §6.3): on every page whose
// main data request fails, Yu "can't reach the depot" and no bubble states a
// count or an all-clear the page does not have. The depot state from the
// layout still loads (3 errors waiting) and must not leak into the bubbles.

// A path pattern for requests that go through fetch; a mock name for the few
// operations still served by the in-memory layer.
const pages: Array<[path: string, failing: RegExp | 'listErrors']> = [
  ['/runs', /^\/api\/runs$/],
  ['/runs/42', /^\/api\/runs\/42$/],
  ['/runs/42/video/jazz1', /^\/api\/runs\/42\/videos\//],
  ['/routes', /^\/api\/routes$/],
  ['/routes/11111111-1111-4111-8111-111111111111', /^\/api\/routes/],
  ['/errors', 'listErrors'],
  ['/errors?tab=deferred', 'listErrors'],
  ['/errors/deferred/requeue', /^\/api\/stranded-videos$/],
  ['/videos/abcdefghijk', /^\/api\/videos\/abcdefghijk$/],
  ['/videos?q=jazz', /^\/api\/videos\/search$/],
  ['/analytics', /^\/api\/analytics\/trends$/],
  ['/analytics?tab=quota', /^\/api\/analytics\/quota$/],
  ['/analytics/channels', /^\/api\/analytics\/channels$/],
  ['/analytics/channels/UCdemo1', /^\/api\/analytics\/channels\/UCdemo1$/],
  ['/backtest', /^\/api\/routes$/],
  ['/history', /^\/api\/config\/versions$/],
  ['/settings', /^\/api\/settings$/],
]

let failing: RegExp | null = null
const realFetch = globalThis.fetch

beforeEach(() => {
  setYuPrefs({ chattiness: 'brief' })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    if (failing && (init?.method ?? 'GET') === 'GET' && failing.test(path)) {
      return new Response(JSON.stringify({ error: 'down' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
    }
    return realFetch(input, init)
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
  failing = null
  vi.restoreAllMocks()
  localStorage.clear()
  setYuPrefs(defaultYuPrefs)
})

describe('Yu offline on every page whose main request fails', () => {
  it.each(pages)('%s', async (path, fails) => {
    if (fails === 'listErrors') vi.spyOn(mock, 'listErrors').mockRejectedValue(new Error('down'))
    else failing = fails
    const base = await mock.getOverview()
    vi.spyOn(mock, 'getOverview').mockResolvedValue({ ...base, error_count: 3 })
    render(
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </MemoryRouter>,
    )
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText("Yu · can't reach the depot", { selector: 'p' })).toBeInTheDocument()
    expect(within(stage).getByText("I can't reach the depot right now.")).toBeInTheDocument()
    const said = [...stage.querySelectorAll('.ui-bubble')].map((b) => b.textContent ?? '').join(' ')
    expect(said).not.toMatch(/\d/)
    expect(said).not.toMatch(/all clear|all quiet|went wrong/i)
  })
})
