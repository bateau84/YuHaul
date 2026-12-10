// Pure helpers for the saved playlist list's pickers (design "Playlist
// Pickers — Saved List and Explicit Refresh", D2 and D3).
import type { PlaylistListState } from '../hooks/usePlaylistList'
import type { Playlist } from '../types'

// listTime formats a saved list's fetched_at in the device's time zone:
// "today at 08:40", "yesterday at 21:15", "3 Dec at 08:40" (year only if it
// differs from the current year). No relative age (design D2).
export function listTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const clock = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((day(now) - day(d)) / 86_400_000)
  if (diffDays === 0) return `today at ${clock}`
  if (diffDays === 1) return `yesterday at ${clock}`
  const date = d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  })
  return `${date} at ${clock}`
}

// loadedPlaylists returns the saved list's playlists, or [] when none is loaded.
export function loadedPlaylists(state: PlaylistListState): Playlist[] {
  return state.read.phase === 'ready' && state.read.list.status === 'loaded' ? state.read.list.playlists : []
}

// The picker's placeholder for the current list state.
export function pickerPlaceholder(state: PlaylistListState): string {
  const r = state.read
  if (r.phase === 'reading') return 'Loading playlists…'
  if (r.phase === 'failed') return 'Playlists unavailable'
  if (r.list.status === 'not_connected') return 'No playlists'
  if (r.list.status === 'not_loaded') return 'No playlists loaded'
  return r.list.playlists.length === 0 ? 'No playlists' : 'Select a playlist'
}

// The D3 label for a saved target, and the note under the picker when a
// loaded list lacks it. "Unavailable" is never claimed.
export function savedTargetLabel(state: PlaylistListState, id: string): { label: string; missingFrom?: string } {
  const r = state.read
  if (r.phase === 'ready' && r.list.status === 'loaded' && r.list.playlists.length > 0) {
    const found = r.list.playlists.find((p) => p.playlist_id === id)
    if (found) return { label: found.playlist_name }
    return { label: `Playlist ${id} (not in the list)`, missingFrom: r.list.fetchedAt }
  }
  return { label: `Playlist ${id}` }
}
