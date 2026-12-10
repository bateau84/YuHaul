// Saved playlist list bodies (ARS-001 wire form) for tests.
import type { MockSavedPlaylists } from '../api/mock'
import type { Playlist } from '../types'

export const FETCHED_AT = '2026-12-10T08:40:00Z'

export function loadedList(playlists: Playlist[], fetchedAt = FETCHED_AT): MockSavedPlaylists {
  return { status: 'loaded', fetched_at: fetchedAt, playlists }
}

export function notLoaded(): MockSavedPlaylists {
  return { status: 'not_loaded', fetched_at: null, playlists: [] }
}

export function notConnected(): MockSavedPlaylists {
  return { status: 'not_connected', fetched_at: null, playlists: [] }
}
