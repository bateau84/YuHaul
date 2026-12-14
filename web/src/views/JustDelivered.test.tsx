// Just delivered — the postcard stack (Depot Board design §9.1).
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { JustDelivered, type JustDeliveredProps } from './JustDelivered'
import type { VideoOutcome } from '../types'

function video(i: number, extra: Partial<VideoOutcome> = {}): VideoOutcome {
  return {
    id: i, video_id: `v${i}`, channel_id: 'c', processing_state: 'completed', final_outcome: 'accepted',
    current_local_metadata: {
      attribution: 'current_local_not_necessarily_evaluated',
      title: `Video ${i}`, title_availability: 'current_local',
      channel_name: 'Chill Nation', channel_name_availability: 'current_local',
      duration_seconds: 252, duration_availability: 'current_local',
    },
    route_decisions: [{
      route_id: 'r3-0000-0000', route_name: 'Drum & Bass', route_name_source: 'run_snapshot', evaluation_order: 1, decision: 'matched',
      action_counts: { succeeded: 1, failed: 0, deferred: 0, not_attempted: 0 },
    }],
    continued_decision_run_ids: [],
    ...extra,
  } as VideoOutcome
}

const many = (n: number) => Array.from({ length: n }, (_, i) => video(i + 1))

function renderStack(props: Partial<JustDeliveredProps> = {}) {
  return render(
    <MemoryRouter>
      <JustDelivered
        runId={112}
        videos={many(6)}
        routeNumbers={new Map([['r3-0000-0000', '03']])}
        finishedAt={new Date(2026, 11, 11, 7, 0).toISOString()}
        motion="still"
        look="tv-cart"
        outfit={null}
        {...props}
      />
    </MemoryRouter>,
  )
}
const region = () => screen.getByRole('region', { name: 'Just delivered' })

describe('states by count', () => {
  it('0: "Nothing delivered in haul {id}." and no card', () => {
    renderStack({ videos: [] })
    expect(within(region()).getByText('Nothing delivered in haul 112.')).toBeInTheDocument()
    expect(region().querySelector('.postcard')).toBeNull()
  })

  it('1: one card, nothing behind, no counter, buttons or All link', () => {
    renderStack({ videos: many(1) })
    expect(region().querySelectorAll('.postcard--top')).toHaveLength(1)
    expect(region().querySelectorAll('.postcard--behind')).toHaveLength(0)
    expect(region().querySelector('.postcards__counter, .postcards__counter--phone')).toBeNull()
    expect(within(region()).queryByRole('button', { name: /Previous|Next|Show postcard/ })).toBeNull()
    expect(within(region()).queryByRole('link', { name: /^All / })).toBeNull()
    expect(within(region()).getByRole('link', { name: 'Video 1' })).toHaveAttribute('href', '/runs/112/video/v1')
    expect(within(region()).getByText('Chill Nation · 4:12')).toBeInTheDocument()
    expect(within(region()).getByText('→ route 03 · Drum & Bass')).toBeInTheDocument()
  })

  it('3: n − 1 cards behind, the counter, buttons, next titles and "All 3"', () => {
    renderStack({ videos: many(3) })
    expect(region().querySelectorAll('.postcard--behind')).toHaveLength(2)
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 1 of 3')).toBeInTheDocument()
    expect(within(region()).getByRole('link', { name: 'All 3 in haul 112 ›' })).toHaveAttribute('href', '/runs/112?outcome=accepted')
  })

  it.each([6, 100])('%i: the top card and three behind, three next titles, the same section', (n) => {
    renderStack({ videos: many(n) })
    expect(region().querySelectorAll('.postcard--behind')).toHaveLength(3)
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText(`Postcard 1 of ${n}`)).toBeInTheDocument()
    const next = within(region()).getByRole('list', { name: 'Up next' })
    expect(within(next).getAllByRole('button').map((b) => b.textContent)).toEqual(['Video 2', 'Video 3', 'Video 4'])
    expect(within(next).queryAllByRole('link')).toHaveLength(0)
    expect(within(region()).getByRole('link', { name: `All ${n} in haul 112 ›` })).toBeInTheDocument()
    // Only the shown cards are drawn.
    expect(region().querySelectorAll('svg.cover-art')).toHaveLength(4)
  })

  it('could-not-read keeps its message', () => {
    renderStack({ videos: null })
    expect(within(region()).getByText('The delivered videos of haul 112 could not be read.')).toBeInTheDocument()
  })
})

describe('the top postcard', () => {
  it('card and title are one link (one tab stop), the art and postmark hidden from assistive technology', () => {
    renderStack()
    const top = region().querySelector('.postcard--top')!
    expect(top.tagName).toBe('A')
    expect(top).toHaveAttribute('href', '/runs/112/video/v1')
    expect(top).toHaveAttribute('tabindex', '-1')
    expect(top).toHaveAttribute('aria-hidden', 'true')
    expect(top.querySelector('svg.cover-art')).toHaveAttribute('aria-hidden', 'true')
    expect(top.querySelector('.postcard__postmark')).toHaveTextContent(/^ROUTE 03/)
    expect(top.querySelector('.postcard__postmark')).toHaveTextContent(/11 DEC|DEC 11/)
    expect(top.querySelector('.postcard__duration')).toHaveTextContent('4:12')
  })

  it('postmark: the short ID when the route is gone, HAUL {N} for a continued decision, DELIVERED otherwise', () => {
    const { unmount } = renderStack({ videos: [video(1)], routeNumbers: new Map() })
    expect(region().querySelector('.postcard__postmark')).toHaveTextContent(/^ROUTE r3-0000-/)
    expect(within(region()).getByText('→ route r3-0000- · Drum & Bass')).toBeInTheDocument()
    unmount()
    const second = renderStack({ videos: [video(1, { continued_decision_run_ids: [97] })] })
    expect(region().querySelector('.postcard__postmark')).toHaveTextContent(/^HAUL 97/)
    expect(within(region()).getByText("continues haul 97's decision")).toBeInTheDocument()
    second.unmount()
    renderStack({ videos: [video(1, { route_decisions: [] })] })
    expect(region().querySelector('.postcard__postmark')).toHaveTextContent(/^DELIVERED/)
    expect(within(region()).getByText('no playlist addition recorded in this haul')).toBeInTheDocument()
  })

  it('a seasonal stamp on the paper margin only while an outfit applies', () => {
    const { unmount } = renderStack({ outfit: 'christmas' })
    expect(region().querySelector('.postcard__stamp')).toHaveTextContent('🎄')
    unmount()
    renderStack({ outfit: null })
    expect(region().querySelector('.postcard__stamp')).toBeNull()
  })

  it('an unavailable title says so, with the video ID', () => {
    renderStack({ videos: [video(1, { current_local_metadata: { attribution: 'current_local_not_necessarily_evaluated', title_availability: 'known_expired', channel_name_availability: 'withheld', duration_availability: 'unavailable' } as VideoOutcome['current_local_metadata'] })] })
    expect(within(region()).getByRole('link', { name: 'Video title unavailable — local metadata expired · Video ID v1' })).toBeInTheDocument()
  })
})

describe('Up next and the cards behind (BR-048 AC4)', () => {
  it('an Up next title brings its card to the top, focuses its title link and announces only the position', () => {
    renderStack({ videos: many(6) })
    const jump = within(region()).getByRole('button', { name: 'Show postcard 3: Video 3' })
    fireEvent.click(jump)
    expect(region().querySelector('.postcards__counter')).toHaveTextContent('Postcard 3 of 6')
    const title = within(region()).getByRole('link', { name: 'Video 3' })
    expect(document.activeElement).toBe(title)
    expect(within(region()).getByRole('status')).toHaveTextContent(/^Postcard 3 of 6$/)
    // The list now shows the three cards after the new top card.
    expect(within(within(region()).getByRole('list', { name: 'Up next' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Show postcard 4: Video 4', 'Show postcard 5: Video 5', 'Show postcard 6: Video 6',
    ])
  })

  it('Cozy slides like Next; Still changes at once', () => {
    const { unmount } = renderStack({ motion: 'cozy' })
    fireEvent.click(within(region()).getByRole('button', { name: 'Show postcard 2: Video 2' }))
    expect(region().querySelector('.postcard--leaving-next')).not.toBeNull()
    unmount()
    renderStack({ motion: 'still' })
    fireEvent.click(within(region()).getByRole('button', { name: 'Show postcard 2: Video 2' }))
    expect(region().querySelector('.postcard--leaving')).toBeNull()
  })

  it('the cards behind are inert: hidden, not focusable, no link, a click does nothing', () => {
    renderStack({ videos: many(6) })
    const behind = [...region().querySelectorAll('.postcard--behind')]
    expect(behind).toHaveLength(3)
    for (const b of behind) {
      expect(b).toHaveAttribute('aria-hidden', 'true')
      expect(b.tagName).toBe('SPAN')
      expect(b.querySelector('a, button, [tabindex]')).toBeNull()
      fireEvent.click(b)
    }
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 1 of 6')).toBeInTheDocument()
  })

  it('keyboard order: source label, title, Watch, Previous, Next, Up next, All', () => {
    renderStack({ videos: many(6) })
    const order = [...region().querySelectorAll('a:not([tabindex="-1"]), button')].map((el) => el.getAttribute('aria-label') ?? el.textContent)
    expect(order).toEqual(['About the sources', 'Video 1', 'Watch on YouTube: Video 1 (opens in a new tab)', '‹ Previous', 'Next ›', 'Show postcard 2: Video 2', 'Show postcard 3: Video 3', 'Show postcard 4: Video 4', 'All 6 in haul 112 ›'])
  })
})

describe('flipping', () => {
  it('Next and Previous move one card, never wrap, and announce politely', () => {
    renderStack({ videos: many(3) })
    const prev = within(region()).getByRole('button', { name: '‹ Previous' })
    const next = within(region()).getByRole('button', { name: 'Next ›' })
    const status = within(region()).getByRole('status')
    expect(prev).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(prev)
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 1 of 3')).toBeInTheDocument()
    expect(status).toHaveTextContent('')
    fireEvent.click(next)
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 2 of 3')).toBeInTheDocument()
    expect(status).toHaveTextContent('Postcard 2 of 3: Video 2')
    expect(region().querySelector('.postcard--top')).toHaveAttribute('href', '/runs/112/video/v2')
    fireEvent.click(next)
    expect(next).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(next)
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 3 of 3')).toBeInTheDocument()
    expect(region().querySelectorAll('.postcard--behind')).toHaveLength(0)
    fireEvent.click(prev)
    expect(status).toHaveTextContent('Postcard 2 of 3: Video 2')
  })

  it('← and → flip while focus is on either button; focus stays on it', () => {
    renderStack({ videos: many(6) })
    const next = within(region()).getByRole('button', { name: 'Next ›' })
    next.focus()
    fireEvent.keyDown(next, { key: 'ArrowRight' })
    fireEvent.keyDown(next, { key: 'ArrowRight' })
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 3 of 6')).toBeInTheDocument()
    fireEvent.keyDown(next, { key: 'ArrowLeft' })
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 2 of 6')).toBeInTheDocument()
    expect(document.activeElement).toBe(next)
  })

  it('Still swaps at once; Cozy slides the old card aside while the next settles', async () => {
    const { unmount } = renderStack({ motion: 'still' })
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(region().querySelector('.postcard--leaving')).toBeNull()
    expect(region().querySelector('.postcard--arriving')).toBeNull()
    unmount()
    renderStack({ motion: 'cozy' })
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    const leaving = region().querySelector('.postcard--leaving-next')!
    expect(leaving).toHaveAttribute('aria-hidden', 'true')
    expect(region().querySelector('.postcard--arriving')).not.toBeNull()
    // Gone once the 200 ms slide is over.
    await waitFor(() => expect(region().querySelector('.postcard--leaving')).toBeNull())
  })

  it('the same video always gets the same card', () => {
    const first = renderStack({ videos: many(4) })
    const art = region().querySelector('.postcard--top svg.cover-art')!.outerHTML
    first.unmount()
    renderStack({ videos: many(4) })
    expect(region().querySelector('.postcard--top svg.cover-art')!.outerHTML).toBe(art)
  })
})

describe('YouTube attribution in the stack (BR-048, §9.1)', () => {
  it('the heading row credits YouTube and YuHaul\'s art; no label without cards', () => {
    const { unmount } = renderStack()
    const row = region().querySelector('.source-row')!
    expect(row).toHaveTextContent('Just delivered')
    expect(within(row as HTMLElement).getByText('from YouTube · art by YuHaul')).toBeInTheDocument()
    expect(within(row as HTMLElement).getByRole('button', { name: 'About the sources' })).toHaveAccessibleDescription('Titles and channel names come from YouTube. Cover art is drawn by YuHaul.')
    unmount()
    renderStack({ videos: [] })
    expect(region().querySelector('.source-label')).toBeNull()
  })

  it('Watch on YouTube for the top card only, after channel and duration, following each flip', () => {
    renderStack({ videos: many(6) })
    const watch = () => within(region()).getAllByRole('link', { name: /^Watch on YouTube/ })
    expect(watch()).toHaveLength(1)
    expect(watch()[0]).toHaveAccessibleName('Watch on YouTube: Video 1 (opens in a new tab)')
    expect(watch()[0]).toHaveAttribute('href', 'https://www.youtube.com/watch?v=v1')
    expect(watch()[0]).toHaveAttribute('target', '_blank')
    const meta = region().querySelector('.postcards__meta')!
    expect(meta.compareDocumentPosition(watch()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(watch()).toHaveLength(1)
    expect(watch()[0]).toHaveAttribute('href', 'https://www.youtube.com/watch?v=v2')
    // The cards behind never carry one.
    for (const b of region().querySelectorAll('.postcard--behind')) expect(b.querySelector('a')).toBeNull()
  })

  it('a flip closes an open source popover (the section shows another item)', () => {
    renderStack({ videos: many(6) })
    const info = within(region()).getByRole('button', { name: 'About the sources' })
    fireEvent.click(info)
    expect(info).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(info).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('phone fold, rule 7: the counter on the source label\'s line (≤ 480 px)', () => {
  it('reading order: heading, counter, label, then the card and title', () => {
    renderStack({ videos: many(6) })
    const row = region().querySelector('.source-row')!
    const parts = [...row.children].map((el) => el.className)
    expect(parts[0]).toMatch(/ui-panel__title/)
    expect(row.querySelector('.postcards__counter--phone [aria-hidden="true"]')).toHaveTextContent('1 / 6')
    const counter = row.querySelector('.postcards__counter--phone')!
    const label = row.querySelector('.source-label')!
    expect(counter.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const title = within(region()).getByRole('link', { name: 'Video 1' })
    expect(label.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('follows a flip; with one delivery the label is alone on the line', () => {
    const { unmount } = renderStack({ videos: many(6) })
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(region().querySelector('.postcards__counter--phone [aria-hidden="true"]')).toHaveTextContent('2 / 6')
    expect(region().querySelector('.postcards__counter--phone .sr-only')).toHaveTextContent('Postcard 2 of 6')
    unmount()
    renderStack({ videos: many(1) })
    expect(region().querySelector('.postcards__counter--phone')).toBeNull()
    expect(region().querySelector('.source-row .source-label')).not.toBeNull()
  })
})

describe('phone counter format (rule 7, amended)', () => {
  it('shows "{i} / {n}", reads "Postcard {i} of {n}", with no thousands separator', () => {
    renderStack({ videos: many(1000) })
    const c = region().querySelector('.postcards__counter--phone')!
    expect(c.querySelector('[aria-hidden="true"]')!.textContent).toBe('1 / 1000')
    expect(c.querySelector('.sr-only')!.textContent).toBe('Postcard 1 of 1000')
    expect(c.textContent).not.toMatch(/1[,. \u00a0\u202f]000/)
  })
})

// Yu After Hours (§9.1, 2026-12-14): only the settled front postcard's art can move.
describe('After Hours motion on the front postcard', () => {
  const stackElement = (props: Partial<JustDeliveredProps> = {}) => (
    <MemoryRouter>
      <JustDelivered runId={112} videos={many(6)} routeNumbers={new Map([['r3-0000-0000', '03']])} motion="still" look="tv-cart" outfit={null} {...props} />
    </MemoryRouter>
  )
  const moving = () => [...region().querySelectorAll('svg.cover-art')].filter((s) => s.getAttribute('data-motion') !== 'still')
  const front = () => region().querySelector('.postcard--top svg.cover-art')!

  it.each(['cozy', 'lively'] as const)('%s: the front card moves and nothing behind it does', (motion) => {
    renderStack({ motion })
    expect(front()).toHaveAttribute('data-motion', motion)
    expect(moving()).toHaveLength(1)
    expect(region().querySelectorAll('.postcard--behind svg.cover-art')).toHaveLength(3)
  })

  it('Still: nothing moves, and the card looks the same as when it moves', () => {
    const still = renderStack({ motion: 'still' })
    const restingArt = front().outerHTML
    expect(moving()).toHaveLength(0)
    still.unmount()
    renderStack({ motion: 'lively' })
    expect(front().outerHTML.replace('data-motion="lively"', 'data-motion="still"')).toBe(restingArt)
  })

  it('a turn stops the outgoing art, and the new card starts only once it has settled', async () => {
    renderStack({ motion: 'lively' })
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(region().querySelector('.postcard--leaving')).not.toBeNull()
    expect(moving()).toHaveLength(0)
    await waitFor(() => expect(region().querySelector('.postcard--leaving')).toBeNull())
    expect(moving()).toHaveLength(1)
    expect(front()).toHaveAttribute('data-motion', 'lively')
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 2 of 6')).toBeInTheDocument()
  })

  it('a rapid change never leaves two running', async () => {
    renderStack({ motion: 'lively' })
    const next = within(region()).getByRole('button', { name: 'Next ›' })
    for (let i = 0; i < 4; i++) {
      fireEvent.click(next)
      expect(moving()).toHaveLength(0)
    }
    fireEvent.click(within(region()).getAllByRole('button', { name: /^Show postcard/ })[0])
    expect(moving()).toHaveLength(0)
    await waitFor(() => expect(region().querySelector('.postcard--leaving')).toBeNull())
    expect(moving()).toHaveLength(1)
  })

  it('Pause or reduced motion stop it at once; resuming moves only the selected front card and queues nothing', async () => {
    const { rerender } = render(stackElement({ motion: 'lively' }))
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    await waitFor(() => expect(moving()).toHaveLength(1))
    rerender(stackElement({ motion: 'still' }))
    expect(moving()).toHaveLength(0)
    // With motion off a choice goes straight to the selected card: no slide.
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(region().querySelector('.postcard--leaving, .postcard--arriving')).toBeNull()
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 3 of 6')).toBeInTheDocument()
    rerender(stackElement({ motion: 'lively' }))
    expect(moving()).toHaveLength(1)
    expect(front()).toHaveAttribute('data-motion', 'lively')
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 3 of 6')).toBeInTheDocument()
  })

  // Review blocker: a Pause or reduced motion that arrives during a turn must
  // cancel that turn. The outgoing copy must not be painted over the newly
  // selected card, and a quick resume must not bring its slides back.
  it.each([
    ['Pause', 'lively'],
    ['reduced motion', 'cozy'],
  ] as const)('%s during a turn cancels it: no outgoing card, and resuming before the old timer ends brings back no slide', async (_, level) => {
    const { rerender } = render(stackElement({ motion: level }))
    fireEvent.click(within(region()).getByRole('button', { name: 'Next ›' }))
    expect(region().querySelector('.postcard--leaving')).not.toBeNull()
    rerender(stackElement({ motion: 'still' }))
    expect(region().querySelector('.postcard--leaving')).toBeNull()
    expect(region().querySelector('.postcard--arriving')).toBeNull()
    expect(within(region().querySelector('.postcards__info') as HTMLElement).getByText('Postcard 2 of 6')).toBeInTheDocument()
    // Resumed well inside the original 300 ms: still no slide, and the art is not moving yet.
    rerender(stackElement({ motion: level }))
    expect(region().querySelector('.postcard--leaving, .postcard--arriving')).toBeNull()
    expect(front()).toHaveAttribute('data-motion', level)
    await new Promise((r) => setTimeout(r, 400))
    expect(region().querySelector('.postcard--leaving, .postcard--arriving')).toBeNull()
    expect(moving()).toHaveLength(1)
  })

  it('a quiet refresh leaves the current cover alone when its inputs are unchanged', () => {
    const { rerender } = render(stackElement({ motion: 'lively' }))
    const art = front()
    const html = art.outerHTML
    rerender(stackElement({ motion: 'lively', videos: many(6) }))
    expect(front()).toBe(art)
    expect(front().outerHTML).toBe(html)
    // A longer list behind the front card changes nothing about it either.
    rerender(stackElement({ motion: 'lively', videos: many(9) }))
    expect(front()).toBe(art)
  })

  it('the moving art is decorative: no focus stop, no title and no announcement', () => {
    renderStack({ motion: 'lively' })
    expect(region().querySelector('svg.cover-art a, svg.cover-art [tabindex], svg.cover-art title')).toBeNull()
    expect(region().querySelector('p[role="status"]')).toHaveTextContent('')
  })
})
