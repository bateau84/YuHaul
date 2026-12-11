import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { useLayoutEffect, useRef } from 'react'
import { usePlaylistList } from './usePlaylistList'
import * as mock from '../api/mock'
import { loadedList, notLoaded } from '../test/playlists'

// Presses the button as soon as it exists: in a layout effect of the commit
// that first shows the ready list, before React runs that commit's passive
// effects. A real click can land in the same window.
function PressOnFirstReady() {
  const state = usePlaylistList()
  const pressed = useRef(false)
  useLayoutEffect(() => {
    if (state.read.phase === 'ready' && !pressed.current) {
      pressed.current = true
      state.refresh()
    }
  })
  return <p>{state.message?.text ?? state.read.phase}</p>
}

describe('usePlaylistList', () => {
  afterEach(() => vi.restoreAllMocks())

  it('a press in the first commit that shows the list is not ignored', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
    const refresh = vi.spyOn(mock, 'refreshPlaylists').mockResolvedValue({ status: 200, body: loadedList([]) })
    render(<PressOnFirstReady />)
    await screen.findByText('✓ Loaded 0 playlists from YouTube.')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

})
