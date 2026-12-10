// Saved playlist list (ADR-039, ARS-001 §GET /api/playlists and
// §POST /api/playlists/refresh). Reading the saved list is free; only
// refreshPlaylists asks YouTube, and only a person's press may call it.
import { ApiError } from './core'
import type { Playlist } from '../types'

export type SavedPlaylistList =
  | { status: 'loaded'; fetchedAt: string; playlists: Playlist[] }
  | { status: 'not_loaded' | 'not_connected'; fetchedAt: null; playlists: Playlist[] }

// The outcome of one refresh request, one kind per ARS-001 row; 'unknown'
// covers no response and any response the client does not recognise.
export type RefreshOutcome =
  | { kind: 'ok'; list: SavedPlaylistList & { status: 'loaded' } }
  | { kind: 'quota_exhausted' }
  | { kind: 'not_connected' }
  | { kind: 'upstream_failed' }
  | { kind: 'save_failed' }
  | { kind: 'unknown' }

function isPlaylist(v: unknown): v is Playlist {
  return typeof v === 'object' && v !== null &&
    typeof (v as Playlist).playlist_id === 'string' && typeof (v as Playlist).playlist_name === 'string'
}

// parseSavedList returns null for any body ARS-001 does not allow: an unknown
// status, a missing field or a non-array list is a failure, never an empty list.
export function parseSavedList(body: unknown): SavedPlaylistList | null {
  if (typeof body !== 'object' || body === null) return null
  const { status, fetched_at: fetchedAt, playlists } = body as Record<string, unknown>
  if (!Array.isArray(playlists) || !playlists.every(isPlaylist)) return null
  if (status === 'loaded' && typeof fetchedAt === 'string' && !Number.isNaN(Date.parse(fetchedAt))) {
    return { status, fetchedAt, playlists }
  }
  if ((status === 'not_loaded' || status === 'not_connected') && fetchedAt === null && playlists.length === 0) {
    return { status, fetchedAt: null, playlists: [] }
  }
  return null
}

// getSavedPlaylists reads the saved list. It never asks YouTube. It throws on
// a failed read or a malformed body.
export async function getSavedPlaylists(): Promise<SavedPlaylistList> {
  const res = await fetch('/api/playlists', { headers: { 'Content-Type': 'application/json' } })
  if (!res.ok) throw new ApiError(res.status, 'failed to read playlists')
  const list = parseSavedList(await res.json().catch(() => null))
  if (!list) throw new ApiError(res.status, 'unrecognised playlist list')
  return list
}

// refreshPlaylists asks YouTube for the whole list. Call it only from a
// load/refresh button press. It never throws.
export async function refreshPlaylists(): Promise<RefreshOutcome> {
  let res: Response
  try {
    res = await fetch('/api/playlists/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
  } catch {
    return { kind: 'unknown' }
  }
  const body: unknown = await res.json().catch(() => null)
  const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined
  if (res.status === 200) {
    const list = parseSavedList(body)
    return list?.status === 'loaded' ? { kind: 'ok', list } : { kind: 'unknown' }
  }
  if (res.status === 429 && error === 'quota_exhausted') return { kind: 'quota_exhausted' }
  if (res.status === 409 && error === 'not_connected') return { kind: 'not_connected' }
  if (res.status === 502) return { kind: 'upstream_failed' }
  if (res.status === 500) return { kind: 'save_failed' }
  return { kind: 'unknown' }
}
