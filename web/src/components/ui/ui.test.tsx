import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { Board, BoardRow, BoardStatus, Button, Chip, CountStrip, FlipNumber, Journey, JourneyStop, Panel, SegmentedControl, Switch } from '.'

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
