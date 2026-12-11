import { describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SourceLabel, WatchOnYouTube } from './SourceAttribution'
import { sourceSentence } from '../lib/source-sentence'

// BR-048; admin design, "YouTube Attribution — Source Label and Watch on YouTube".

function popover(text: string) {
  return screen.getByText(text)
}

describe('SourceLabel', () => {
  it('shows its words without interaction and describes the ⓘ button with the popover text', () => {
    render(<SourceLabel text="from YouTube" details="Titles and channel names come from YouTube." />)
    expect(screen.getByText('from YouTube')).toBeVisible()
    const button = screen.getByRole('button', { name: 'About the sources' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveAccessibleDescription('Titles and channel names come from YouTube.')
    expect(popover('Titles and channel names come from YouTube.')).not.toBeVisible()
  })

  it('opens on keyboard focus and closes on blur when not pinned', async () => {
    const user = userEvent.setup()
    render(<><SourceLabel text="from YouTube" details="Titles come from YouTube." /><button>after</button></>)
    await user.tab()
    const button = screen.getByRole('button', { name: 'About the sources' })
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(popover('Titles come from YouTube.')).toBeVisible()
    await user.tab()
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('Escape closes the open popover and focus stays on ⓘ', async () => {
    const user = userEvent.setup()
    render(<SourceLabel text="from YouTube" details="Titles come from YouTube." />)
    const button = screen.getByRole('button', { name: 'About the sources' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })

  it('click pins it open; a second click closes it; a tap outside closes it', async () => {
    const user = userEvent.setup()
    render(<><SourceLabel text="from YouTube" details="Titles come from YouTube." /><p>elsewhere</p></>)
    const button = screen.getByRole('button', { name: 'About the sources' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(button)
    await user.click(screen.getByText('elsewhere'))
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens on hover, stays while the pointer is on the popover, and closes when it leaves both', async () => {
    const user = userEvent.setup()
    render(<><SourceLabel text="from YouTube" details="Titles come from YouTube." /><p>elsewhere</p></>)
    const button = screen.getByRole('button', { name: 'About the sources' })
    await user.hover(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'))
    await user.hover(popover('Titles come from YouTube.'))
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.unhover(popover('Titles come from YouTube.'))
    await user.hover(screen.getByText('elsewhere'))
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'))
  })

  it('only one popover is open at a time', async () => {
    const user = userEvent.setup()
    render(<>
      <SourceLabel text="from YouTube" details="One." />
      <SourceLabel text="names from YouTube" details="Two." />
    </>)
    const [first, second] = screen.getAllByRole('button', { name: 'About the sources' })
    await user.click(first)
    await user.click(second)
    expect(second).toHaveAttribute('aria-expanded', 'true')
    expect(first).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('WatchOnYouTube', () => {
  it('opens the video on YouTube in a new tab, named after its visible words and the title', () => {
    render(<WatchOnYouTube videoId="abc123" title="Late Night Jazz Mix" />)
    const link = screen.getByRole('link', { name: 'Watch on YouTube: Late Night Jazz Mix (opens in a new tab)' })
    expect(link).toHaveAttribute('href', 'https://www.youtube.com/watch?v=abc123')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveTextContent('Watch on YouTube ↗')
  })

  it('names the video by its ID when no title is held, and encodes the ID', () => {
    render(<WatchOnYouTube videoId="dQw4w9WgXcQ" title={null} />)
    expect(screen.getByRole('link', { name: 'Watch on YouTube: video dQw4w9WgXcQ (opens in a new tab)' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    render(<WatchOnYouTube videoId="a&b" title={null} />)
    expect(screen.getByRole('link', { name: /video a&b/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=a%26b')
  })
})

describe('sourceSentence', () => {
  it('lists the kinds shown in the design order, or nothing when none is shown', () => {
    expect(sourceSentence({ titles: true, channelNames: true, durations: true })).toBe('Titles, channel names and durations come from YouTube.')
    expect(sourceSentence({ titles: true, channelNames: true })).toBe('Titles and channel names come from YouTube.')
    expect(sourceSentence({ channelNames: true })).toBe('Channel names come from YouTube.')
    expect(sourceSentence({ playlistNames: true })).toBe('Playlist names come from YouTube.')
    expect(sourceSentence({})).toBeNull()
  })
})

describe('SourceLabel reset', () => {
  it('closes a pinned popover when the section shows a new page, filter or period', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SourceLabel text="from YouTube" details="Titles come from YouTube." resetKey="q|1" />)
    const button = screen.getByRole('button', { name: 'About the sources' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    rerender(<SourceLabel text="from YouTube" details="Titles come from YouTube." resetKey="q|1" />)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    rerender(<SourceLabel text="from YouTube" details="Titles come from YouTube." resetKey="q|2" />)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })
})
