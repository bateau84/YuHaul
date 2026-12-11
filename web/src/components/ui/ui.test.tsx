import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { Board, BoardRow, BoardStatus, BusySpinner, Button, Chip, CountStrip, FlipNumber, Journey, JourneyStop, Panel, SegmentedControl, Switch } from '.'
import { setYuPrefs } from '../../yu/prefs'

describe('shared components (design §14)', () => {
  it('Switch is a labelled role=switch with aria-checked', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Switch label="On the road" checked={false} onChange={onChange} description="Parked when off." />)
    const sw = screen.getByRole('switch', { name: 'On the road' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    expect(sw).toHaveAccessibleDescription('Parked when off.')
    fireEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith(true)
    rerender(<Switch label="On the road" checked onChange={onChange} />)
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  })

  it('SegmentedControl is a named group of radios', () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        legend="Motion"
        value="cozy"
        onChange={onChange}
        options={[
          { value: 'still', label: 'Still' },
          { value: 'cozy', label: 'Cozy' },
        ]}
      />,
    )
    const group = screen.getByRole('group', { name: 'Motion' })
    expect(within(group).getByRole('radio', { name: 'Cozy' })).toBeChecked()
    fireEvent.click(within(group).getByRole('radio', { name: 'Still' }))
    expect(onChange).toHaveBeenCalledWith('still')
  })

  it('Board is a captioned table with row headers and worded statuses', () => {
    render(
      <Board caption="Departures for haul 43" columns={['Route', 'Delivered', 'Status']}>
        <BoardRow cells={['01 New Discoveries', 2, <BoardStatus key="s" tone="ok">● ON TIME</BoardStatus>]} />
        <BoardRow dimmed cells={['04 Old', 0, <BoardStatus key="s" tone="muted">PARKED</BoardStatus>]} />
      </Board>,
    )
    const table = screen.getByRole('table', { name: 'Departures for haul 43' })
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3)
    expect(within(table).getByRole('rowheader', { name: '01 New Discoveries' })).toBeInTheDocument()
    expect(within(table).getByText('● ON TIME')).toBeInTheDocument()
  })

  it('CountStrip reads Unknown, never 0, for an unknown count', () => {
    render(<CountStrip label="Haul counts" items={[{ label: 'Picked up', value: 12 }, { label: 'Delivered', value: null }]} />)
    expect(screen.getByText('Picked up').nextSibling).toHaveTextContent('12')
    expect(screen.getByText('Delivered').nextSibling).toHaveTextContent('Unknown')
  })

  it('Journey is an ordered list of stops with h2 headings and hidden decoration', () => {
    render(
      <Journey label="Journey">
        <JourneyStop kind="picked-up" heading="Picked up" />
        <JourneyStop kind="no-match" heading="Route 02 · Ambient: didn't match">
          Duration longer than 10 min → no (6:40)
        </JourneyStop>
      </Journey>,
    )
    const list = screen.getByRole('list', { name: 'Journey' })
    expect(list.tagName).toBe('OL')
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[1]).getByRole('heading', { level: 2, name: "Route 02 · Ambient: didn't match" })).toBeInTheDocument()
    expect(items[0].querySelector('.ui-journey__dot')).toHaveAttribute('aria-hidden', 'true')
  })

  it('Panel, Chip and Button render their words', () => {
    render(
      <Panel title="Just delivered">
        <Chip tone="ok">Delivered</Chip>
        <Button variant="primary">Haul now</Button>
      </Panel>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Just delivered' })).toBeInTheDocument()
    expect(screen.getByText('Delivered')).toHaveClass('ui-chip--ok')
    expect(screen.getByRole('button', { name: 'Haul now' })).toHaveAttribute('type', 'button')
  })

  // A label that arrives later must not replace the heading: callers holding
  // the heading (or its section) would be left with a detached node.
  it('keeps the same heading element when its source label appears', () => {
    const { rerender } = render(<Panel title="Just delivered" label={false}>x</Panel>)
    const heading = screen.getByRole('heading', { level: 2, name: 'Just delivered' })
    rerender(<Panel title="Just delivered" label={<span>from YouTube</span>}>x</Panel>)
    expect(heading).toBeInTheDocument()
    expect(heading.closest('section')).not.toBeNull()
    expect(heading.nextElementSibling).toHaveTextContent('from YouTube')
  })
})

describe('FlipNumber (design §8)', () => {
  const flipping = () => screen.getByText(/^\d+$/).classList.contains('ui-flip--flip')

  it('does not flip on first render, flips once per changed value at Cozy and Lively', () => {
    for (const motion of ['cozy', 'lively'] as const) {
      const { rerender, unmount } = render(<FlipNumber value="3" motion={motion} />)
      expect(flipping()).toBe(false)
      rerender(<FlipNumber value="3" motion={motion} />)
      expect(flipping()).toBe(false)
      const before = screen.getByText('3')
      rerender(<FlipNumber value="4" motion={motion} />)
      expect(flipping()).toBe(true)
      // A fresh element, so the one-shot animation runs again for this value.
      expect(screen.getByText('4')).not.toBe(before)
      unmount()
    }
  })

  it('never flips under Still (also what reduced motion and Pause force)', () => {
    const { rerender } = render(<FlipNumber value="3" motion="still" />)
    rerender(<FlipNumber value="4" motion="still" />)
    expect(screen.getByText('4')).not.toHaveClass('ui-flip--flip')
  })
})

describe('BusySpinner (design §8, SC-103: no running animation when motion is off)', () => {
  const reducedMotion = (reduce: boolean) => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
  }
  const icon = (c: HTMLElement) => c.querySelector('svg')

  afterEach(() => {
    setYuPrefs({ motion: 'cozy' })
    // @ts-expect-error jsdom has no matchMedia by default
    delete window.matchMedia
  })

  it('rotates at Cozy when the system allows motion', () => {
    reducedMotion(false)
    const { container } = render(<BusySpinner />)
    expect(icon(container)).toHaveClass('spinner')
    expect(icon(container)).toHaveAttribute('aria-hidden', 'true')
  })

  it('stays as a still icon under the Still setting and under system reduced motion', () => {
    reducedMotion(false)
    setYuPrefs({ motion: 'still' })
    const still = render(<BusySpinner />)
    expect(icon(still.container)).not.toBeNull()
    expect(icon(still.container)).not.toHaveClass('spinner')
    still.unmount()

    setYuPrefs({ motion: 'lively' })
    reducedMotion(true)
    const reduced = render(<BusySpinner />)
    expect(icon(reduced.container)).not.toBeNull()
    expect(icon(reduced.container)).not.toHaveClass('spinner')
  })

  it('the .spinner rotation is only defined for prefers-reduced-motion: no-preference', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
    const rules = css.match(/\.spinner\s*\{[^}]*animation[^}]*\}/g) ?? []
    expect(rules.length).toBeGreaterThan(0)
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.spinner\s*\{\s*animation:/)
    // No other place starts the rotation outside that guard.
    expect(rules).toHaveLength(1)
  })

  it('every rotating spinner in the app goes through BusySpinner', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(name) && !/\.test\./.test(name) && p !== join(process.cwd(), 'src/components/ui/index.tsx')) {
          if (/['"`{ ]spinner['"` }]/.test(readFileSync(p, 'utf8'))) offenders.push(p)
        }
      }
    }
    walk(join(process.cwd(), 'src'))
    expect(offenders).toEqual([])
  })
})
